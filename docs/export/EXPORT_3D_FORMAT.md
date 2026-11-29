# VFXCraftEffect3D 公開交換仕様 版1

2026-11-29 / T13。[JSON Schema](../../schemas/vfxcraft-export-3d.schema.json)。編集用.vcrではなく、外部ランタイムの実装者向けの独立した契約です。Unity/Unrealへそのまま読み込める形式、専用Importer、SDKの提供を意味しません。

## 包装と検証

JSON単体はformat=`VFXCraftEffect3D`、version=1。ZIPはeffect.json、manifest.json（format=`VFXCraftEffectPackage`、version=1、schemaVersion=1）、到達する画像だけをassets/<UUID>.(png|jpg|webp)へ置きます。JSON単体では同じ相対パスに画像を別途配置してください。未使用画像と自作プリセットは同梱しません。パスにOS絶対パス・URL・スクリプトは入りません。

公開版は.vcr論理版8・コンテナ版1と独立。未知の公開版はImporterで拒否し、未対応requiredFeaturesを黙って無視しないでください。JSON Schemaで構造・型・値範囲・未知フィールドを検査し、続いてUUIDの一意性、親/発生器/材質/画像の参照、非循環、キー時刻昇順と重複禁止、非ゼロ方向、単位Quaternionを意味検証してください。Schemaだけでこれら全ての関係は保証できません。出力元は既存の厳格な文書検証を通します。

## フィールド

| フィールド | 意味 |
|---|---|
| name/productionFps/durationUs/loop | 効果名、制作FPS、整数µsの制作尺、出力設定のループ指定 |
| coordinates/requiredFeatures | 座標・色・Alpha契約と必要機能 |
| layers | id、name、parent（nullはroot）、order、visible、emissionStartUs、emissionEndUs（nullは発生終端なし）、transform、tint、opacity、emitter（nullはgroup） |
| transform | translation vec3、rotation Quaternion xyzw、scale 非負vec3 |
| emitters | id、material参照、emission(kindとratePerSecondまたはcount)、lifetimeUs、particle |
| particle | speed、direction vec3、acceleration vec3、space(world/local)、seed uint32、shape(point)、billboard(camera/world-y) |
| materials | id、baseColor Linear RGB、blend(alpha/additive/multiply)、texture参照、appearance、legacyGradient、legacyBloom |
| appearance | opacity、lifetime/spatialの独立colors/alphas、bloomStrength 0〜8。nullは旧版描画規則 |
| animations | layer参照、property、defaultInterpolation、beforeFirst(base/hold)、timeOrigin、keys |
| keys | timeUs（レイヤー開始からの相対整数µs）、value、interpolation（次キーまでの区間） |
| assets | id/name/mediaType/width/height/path。PNG/JPEG/WebPの元バイナリ |
| bloom | 全体共通radius 0〜32画素、threshold 0〜1 |

編集ロック・選択・パネル・ショートカット・出力設定・復元情報は含みません。レイヤーの保存順とは別にorderで2D順を表し、3D透明描画はカメラ座標の粒子中心深度で全レイヤーをまたいで遠方から安定ソートします。同深度は元の安定順。面交差の完全解決は保証しません。

## 座標と階層

右手、+Y上、参照前方−Z、world-unit。前方は交換用の参照軸であり、点発生方向を固定するものではありません。時間は整数µs。方向は単位化し、長さゼロのアニメーション中間値では発生器の基本方向を使用します。回転は単位Quaternion [x,y,z,w]。UIの度数XYZ入力は保存されません。列ベクトル、Local=T×R×S、World(child)=World(parent)×Local(child)。非一様スケールも行列として合成し、粒子の幅/高さは変換後X/Y軸の長さから求めます。3D基準板の幅/高さは0.2 world-unit×particleSize×変換軸長です。

全レイヤーはプロジェクト絶対時刻で評価します。親の開始を子の開始へ加算しません。親の発生停止は子の発生を止めません。祖先visibleのAND、RGB/Alphaの成分ごとの積を現在時刻で適用します。親の開始前は基準Transform/色を使う既存規則を維持します。

## 決定的な発生と運動

レイヤー発生期間は[start,end)。Continuousの基本発生率が正なら開始に粒子番号0。一定率rでは番号iの相対発生時刻はi/r秒。Burstは開始時刻にcount個を各番号0〜count−1で一回発生。end以後は新規生成せず、既存粒子はage < 発生時lifetimeまで生存します。

発生率トラックはStep区間の定数、Linear区間の一次関数r(t)を積分し、累積量が粒子番号iへ達する時刻を逆算します。区間内A(s)=r0*s+slope*s²/2。平坦区間は一次、変化区間の根はs=2*amount/(r0+sqrt(r0²+2*slope*amount))で求めます。初期率0の場合は番号1から。発生時刻そのものは積分の連続値を使い、キー評価用の時刻だけ整数µsへ四捨五入します。粒子キーはlowercase layer UUID + ':' + 発生番号。FPS/到達順/再生速度から番号を発行しません。

発生時に寿命、速度、方向、加速度、particleSizeを評価して固定。ageを秒へ換算しp=unit(direction)*speed*age+0.5*acceleration*age²。World粒子は発生時の階層行列、Local粒子は現在時刻の階層行列で変換します。現在時刻の親Transform、表示、色/Alpha、材質色/Alpha/Bloomは現在評価です。3Dは点発生で、現行のシミュレーションは乱数を消費しません。seedは保存するものの、存在しないランダム分布を外部で追加しないでください。

## キーフレーム

対象はposition/rotation/size/color/opacity/rate/lifetimeUs/speed/direction/acceleration/particleSize/materialColor/materialOpacity/bloomStrength。プロジェクト時刻からそのレイヤーのemissionStartUsを引いてtimeUsへ換算。0キーは基本値、1キー以上はbeforeFirst=holdなら先頭保持、baseなら旧版基本値。末尾以後は末尾保持。区間の補間は前側キーが所有。Stepは次キー時刻で切替。Linearは成分ごと、rotationだけ最短経路のQuaternion SLERP（内積負で片側の符号を反転、近い姿勢は正規化線形）です。

## 色・Alpha・テクスチャ・Bloom

Linear sRGBで、材質色（キーがあればその評価値、なければ基本色）×祖先/自身tint×寿命RGB×空間RGB×テクスチャRGB。Alphaも各独立要素の積。空間グラデーションは板UV中心からの半径0〜1、外周は1にクランプ。色とAlphaの制御点は別々に線形、空列は白/1、端点外は端点保持。表示時にsRGBへ変換。テクスチャはsRGBから線形化し、透明画素の色縁を避けてAlpha重み付きで補間します。

背景合成はNormal: C=Cs*As+Cd*(1−As)、Additive: C=Cs*As+Cd、Multiply: C=Cd*(Cs*As+1−As)。保存される色はStraight、内部GPU/CanvasのPremultiplied処理と区別してください。appearance=nullの旧3Dは丸形クリップなしの角板・Normal・画像なし、legacyGradient/legacyBloomが存在しても新しい発光へ自動変換しません。互換情報を保持したImporterはこの旧描画分岐を維持します。

Bloomは背景と分離した材質別発光成分、強度0は発光なし、半径/しきい値は全体共通。外部エンジンの色管理・トーンマップ・ぼかしにより完全な画素一致は保証しません。通常/加算/乗算が混在しても粒子深度順を優先し、材質ごとに全体順を並べ替えません。cameraは全面追従、world-yは世界Yを保った水平追従で、真上/真下近傍は安定な代替基底を使います。

## サンプルと制約

[基本粒子](examples/basic.json)、[階層](examples/hierarchy.json)、[アニメーション](examples/animated.json)、[画像参照](examples/textured.json)を公開スキーマで検証します。画像付きJSONの素材は同梱PNGを相対パスへ配置します。プロジェクトごとにランダムUUIDを持つので例のIDは制作の識別だけで特別な意味を持ちません。Importerや実行プラグイン、3Dメッシュ、トレイル、力場、カスタムシェーダーは提供しません。

### ランタイム補足

発生率の区間積分はT08の既存スケジューラと同じく最初のrateキーを開始側で保持します。beforeFirst=baseは他の一般キー評価の旧版互換に用います。発光源では線形RGBの最大成分peakがthresholdを超える場合にだけ、Alphaへstrength/(1+strength) * (peak-threshold)/(1-threshold)を掛けます（threshold=1は発光なし）。色空間変換後のPremultiplied発光成分を別バッファへ描画し、Canvasのblur(radius px)とlighter合成を使う現行の基本Bloomです。HDR/トーンマッピングの共通実装を外部エンジンへ保証するものではありません。
