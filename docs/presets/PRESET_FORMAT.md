# .vfxpreset形式 版1

.vcr編集用プロジェクトと区別するプリセット交換ファイル。ZIP内に次の二ファイルだけを持ちます。

- manifest.json: format="VFXCraftPreset"、version=1、presetメタデータ（schemaVersion/id/name/description/category/tags/previewUs/requiredAssetIds）。
- template.vcr: 独立したProjectと必要なPNG/JPEG/WebPの元バイナリ。既存の.vcrコンテナ版1を使用します。

プリセット専用版1と、内部ドキュメントの論理版7は独立です。旧文書の移行・参照・キー・Quaternion検証、CRC-32、重複/不正パス/暗号化/容量/件数/画像寸法検査を再利用します。プリセット内にさらにプリセットを保存する入れ子は拒否します。

参照は画像IDで保持し、OS固有のファイルパスや外部スクリプトは持ちません。ファイル取込のID衝突は新しいプリセットIDでコピーし、既存原本を上書きしません。適用時のID張替え・尺・親ローカル基準の契約は[ADR-015](../architecture/ADR-015.md)。
