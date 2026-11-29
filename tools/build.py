"""教材(content/cards.json)からアプリ用データと音声を作る。

使い方(tools フォルダで):
    .venv/Scripts/python build.py

やること:
  1. 各セリフに音声ファイル名(韓国語の文から決まる)を付けて app/data.json を書く
  2. まだ無い音声だけ app/audio/ に生成する(同じ文は1ファイルを共有)
"""

import asyncio
import hashlib
import json
import re
import sys
from pathlib import Path

import edge_tts

VOICE = "ko-KR-InJoonNeural"
ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "content" / "cards.json"
APP = ROOT / "app"
MARK = re.compile(r"\[([^\]]+)\]\{(\w)\}")


def plain(text: str) -> str:
    return MARK.sub(r"\1", text)


def check(data: dict) -> list[str]:
    """色分けの対応が韓国語と日本語でそろっているか確かめる。"""
    problems = []
    seen = set()
    for card in data["cards"]:
        if card["id"] in seen:
            problems.append(f"{card['id']}: id が重複")
        seen.add(card["id"])
        # 書き漏れは、どの会話かが分かる形で知らせる(このあとの検査は項目がそろっている前提)
        missing = [k for k in ("scene", "first", "cue", "lines") if k not in card]
        for line in card.get("lines", []):
            missing += [f"lines.{k}" for k in ("who", "ko", "ja", "yomi") if k not in line]
        if missing:
            problems.append(f"{card['id']}: 項目が足りない {missing}")
            continue
        if card["lines"][0]["who"] != card["first"]:
            problems.append(f"{card['id']}: first と1行目の話者が違う")
        for line in card["lines"]:
            ko = {k for _, k in MARK.findall(line["ko"])}
            ja = {k for _, k in MARK.findall(line["ja"])}
            if ko != ja:
                problems.append(f"{card['id']} ({line['who']}): 色の対応が不一致 ko={sorted(ko)} ja={sorted(ja)}")
            # 読みは「|」で区切り、韓国語の色付きの語と同じ数・同じ順にする
            chunks = len(MARK.findall(line["ko"]))
            parts = len(line["yomi"].split("|"))
            if parts != chunks:
                problems.append(f"{card['id']} ({line['who']}): 読みの区切りが {parts} 個、韓国語の語が {chunks} 個")
            if "[" in plain(line["ko"]) or "{" in plain(line["ko"]):
                problems.append(f"{card['id']} ({line['who']}): 韓国語の記法が崩れている")
            if "[" in plain(line["ja"]) or "{" in plain(line["ja"]):
                problems.append(f"{card['id']} ({line['who']}): 日本語の記法が崩れている")
    return problems


async def main() -> None:
    data = json.loads(SRC.read_text(encoding="utf-8"))
    problems = check(data)
    if problems:
        print("\n".join(problems))
        sys.exit(1)

    audio_dir = APP / "audio"
    audio_dir.mkdir(parents=True, exist_ok=True)
    texts: dict[str, str] = {}
    for card in data["cards"]:
        for line in card["lines"]:
            text = plain(line["ko"])
            name = hashlib.md5(f"{VOICE}|{text}".encode("utf-8")).hexdigest()[:12] + ".mp3"
            line["audio"] = name
            texts[name] = text

    made = 0
    for name, text in texts.items():
        path = audio_dir / name
        if path.exists() and path.stat().st_size > 0:
            continue
        await edge_tts.Communicate(text, VOICE).save(str(path))
        made += 1

    # 教材を直して使わなくなった音声を消す
    removed = 0
    for path in audio_dir.glob("*.mp3"):
        if path.name not in texts:
            path.unlink()
            removed += 1
    if removed:
        print(f"removed_unused_audio={removed}")

    (APP / "data.json").write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
    lines = sum(len(c["lines"]) for c in data["cards"])
    print(f"cards={len(data['cards'])} lines={lines} audio_files={len(texts)} newly_made={made}")


asyncio.run(main())
