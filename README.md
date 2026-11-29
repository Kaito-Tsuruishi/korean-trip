# 旅の韓国語

韓国旅行のための、自分用の会話練習アプリです。店での注文や買い物、ちょっとした会話を、質問と答えの組で練習します。

- 設計と方針: [docs/plan.md](docs/plan.md)
- アプリ本体: `app/`(サーバー不要。学習記録は端末の中だけに保存)
- 教材: `content/cards.json`
- 教材からデータと音声を作る: `tools/build.py`

## 教材を直したとき

```
cd tools
.venv/Scripts/python build.py
```

`app/data.json` と `app/audio/` が更新されます。main に push すると、GitHub Pages に公開されます。
