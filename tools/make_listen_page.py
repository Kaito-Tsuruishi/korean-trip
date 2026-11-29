"""試作音声の聞き比べページを作る。音声はページ内に埋め込む(単独で開いても鳴る)。

使い方:
    python make_listen_page.py <phrases.json> <音声フォルダ> <出力html>
"""

import base64
import html
import json
import sys
from pathlib import Path

phrases = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))
audio_root = Path(sys.argv[2])
out_path = Path(sys.argv[3])
voices = sorted(d.name for d in audio_root.iterdir() if d.is_dir())
labels = {v: v.replace("ko-KR-", "").replace("MultilingualNeural", "").replace("Neural", "") for v in voices}


def player(voice: str, pid: str) -> str:
    data = base64.b64encode((audio_root / voice / f"{pid}.mp3").read_bytes()).decode("ascii")
    return f'<td><audio controls preload="metadata" src="data:audio/mpeg;base64,{data}"></audio></td>'


rows = []
for p in phrases:
    cells = "".join(player(v, p["id"]) for v in voices)
    rows.append(
        f'<tr><td><div class="ko">{html.escape(p["ko"])}</div>'
        f'<div class="ja">{html.escape(p["ja"])}</div></td>'
        f'<td class="who">{html.escape(p["who"])}</td>{cells}</tr>'
    )

head_cells = "".join(f"<th>{chr(65 + i)}: {labels[v]}</th>" for i, v in enumerate(voices))
names = "、".join(f"{chr(65 + i)} = {labels[v]}" for i, v in enumerate(voices))

page = f"""<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>韓国語音声の試作 聞き比べ</title>
<style>
  body {{ font-family: system-ui, sans-serif; max-width: 860px; margin: 24px auto; padding: 0 16px; line-height: 1.6; }}
  h1 {{ font-size: 1.3rem; }}
  table {{ border-collapse: collapse; width: 100%; }}
  th, td {{ border-bottom: 1px solid #ccc; padding: 8px 6px; text-align: left; vertical-align: middle; }}
  .ko {{ font-size: 1.15rem; }}
  .ja {{ color: #555; font-size: 0.9rem; }}
  .who {{ font-size: 0.8rem; color: #555; white-space: nowrap; }}
  audio {{ width: 220px; height: 34px; }}
</style>
</head>
<body>
<h1>韓国語音声の試作 聞き比べ</h1>
<p>同じ{len(phrases)}フレーズを、男性の声{len(voices)}種類で作りました。{names}。</p>
<table>
<thead><tr><th>フレーズ</th><th>話す人</th>{head_cells}</tr></thead>
<tbody>
{chr(10).join(rows)}
</tbody>
</table>
</body>
</html>
"""
out_path.write_text(page, encoding="utf-8")
print(f"wrote {out_path} ({out_path.stat().st_size // 1024} KB)")
