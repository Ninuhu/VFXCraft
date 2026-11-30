# 公開出力サンプル

basic.json、hierarchy.json、animated.json、textured.jsonはVFXCraftEffect3D版1。各ファイルは同梱の公開JSON Schemaで検証する。textured.jsonが参照するassets/4134d8d6-8000-4000-8000-000000000001.pngは、この作業でコード生成した1×1のマゼンタRGBA PNG。外部画像を再配布していない。

frames/metadata.jsonとeffect_0000.png、effect_0001.pngは正式エクスポート画面が生成した64×36・20FPS・0〜0.1秒（終端除外）の実ファイル。公開フレームSchemaとPNG寸法を検証している。フレームの見た目の拡大ではなく、再配置や時刻処理の実装例として使用する。

これらはゲームエンジンのImporterではない。公開形式の利用条件はプロジェクト全体の配布条件と区別し、リポジトリの公開ライセンスが未設定の状態で第三者の利用権を勝手に確定しない。
