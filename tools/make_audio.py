"""フレーズ一覧(JSON)から韓国語の音声ファイル(mp3)を作る。

使い方:
    python make_audio.py <phrases.json> <出力フォルダ> <音声名> [<音声名> ...]

音声名を複数渡すと、音声ごとのサブフォルダに同じフレーズを作る。
すでにあるファイルは作り直さない。
"""

import asyncio
import json
import sys
from pathlib import Path

import edge_tts


async def main() -> None:
    phrases = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))
    out_root = Path(sys.argv[2])
    voices = sys.argv[3:]
    made = skipped = 0
    for voice in voices:
        out_dir = out_root / voice if len(voices) > 1 else out_root
        out_dir.mkdir(parents=True, exist_ok=True)
        for p in phrases:
            path = out_dir / f"{p['id']}.mp3"
            if path.exists() and path.stat().st_size > 0:
                skipped += 1
                continue
            await edge_tts.Communicate(p["ko"], voice).save(str(path))
            made += 1
    print(f"made={made} skipped={skipped}")


asyncio.run(main())
