# VFXCraftFrames 版1

[JSON Schema](../../schemas/vfxcraft-frames.schema.json)。PNG連番ZIPのmetadata.json、シートZIPのmetadata.json、単体PNGの任意メタデータに使用します。内部.vcr版とは独立です。

上左原点、画素単位、row-major、時間は整数µs。format/version/name/fps/startUs/endUs/loop/includeEnd/frameCountに出力条件を記録します。width/heightはシートなら完成寸法、連番/単体は元フレーム寸法。columns/rows/padding/marginはセル配置です。

framesのindexは0始まり、timeUsは実際の評価時刻、durationUsは次時刻までの間隔、最終はendUsとの差です。非ループの終端追加フレームはdurationUs=0となるため、Importerは明示的な静止終端として扱ってください。終端がFPS格子にない場合、直前のdurationUsは短くなります。ループで終端の二重画像を追加しません。

filenameはZIP内の相対PNG名。連番はeffect_0000.png等で辞書順=時間順。シートはsheet.png、x/yは切片のシート位置、width/heightは切片寸法。sourceWidth/sourceHeightは元サイズ、offsetX/offsetYは元画像内の切出し位置。復元は切片をsourceサイズの透明Canvasのoffsetへ貼ります。pivotは元フレーム中央から切出し位置を引いた値で、切片外の値も有効です。empty=trueでも1×1の透明画像と元の時刻を残し、フレームを削除しません。

トリミングはAlpha > 0（1/255を含む）を残します。不透明背景では無効。トリム片は元サイズの固定セル左上へ配置し、シート内の空きは透明です。高度パッキング/回転はしません。PNGはStraight Alphaで、透明領域にチェッカー/グリッド/ギズモを含めません。

Additive/Multiplyの背景依存性とBloomの発光を、単一透明PNGで任意の背景へ完全再現することは保証しません。通常Alphaでの貼付け用途と、エンジン固有のブレンド設定を区別してください。単色/プロジェクト背景を選ぶと、その色へ合成した結果を焼き込みます。出力は正確品質を使用し、軽量プレビューの設定は引き継ぎません。

寸法の8192上限は環境の対応保証ではありません。現在は画像バッファ見積り512MiBの実装安全弁もあり、8192角は生成前に拒否、4096角単体は予算内でもCanvas/GPUの確保失敗をエラーとします。メモリ見積りは実測値ではありません。

実生成した[メタデータとPNG2枚](examples/frames/metadata.json)をサンプルとして同梱し、公開Schemaと画像寸法を単体テストで検証します。
