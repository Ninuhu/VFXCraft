import fs from "node:fs/promises";

// 保存済みの実測から表を作る。異なる条件の行を混ぜず、未取得FPSを補間しない。
const root="docs/validation/T15/",read=async name=>JSON.parse(await fs.readFile(root+name,"utf8"));
const before=await read("cpu-before.json"),after=await read("cpu-after.json");
let text="# T15 性能測定の比較\n\nCPU評価は3回ウォームアップ＋10回。中央値はms。改善率が負の行は悪化を示す。機体・Node版・OSはJSONに保存。短い測定と並行ブラウザ試験の影響があり、全環境の保証値ではない。\n\n|mode|space|粒子数|変更前中央値|変更後中央値|改善率|描画データ一致|\n|---|---|---:|---:|---:|---:|---|\n";
for(const current of after.measurements){const prior=before.measurements.find(item=>item.mode===current.mode&&item.space===current.space&&item.requested===current.requested);if(!prior)throw new Error("Missing baseline");
    text+=`|${current.mode}|${current.space}|${current.actual}|${prior.medianMs.toFixed(3)}|${current.medianMs.toFixed(3)}|${((1-current.medianMs/prior.medianMs)*100).toFixed(1)}%|${current.fingerprint===prior.fingerprint?"一致":"不一致"}|\n`;}
const paired=await read("cpu-paired.json");
text+="\n## 同一プロセスでの交互比較\n\n上の初回測定とは別に、同じ文書を使い変更前・後の実行順を交互にした。5回ウォームアップ＋30回、長時間ブラウザ試験と並行。ばらつきがあるため、負の改善率もそのまま記録する。参照ソースはfee2bc3。再計測スクリプトは、このコミットのsrcを.local-backups/t15-before-sourceへ用意した環境で実行する。\n\n|mode|space|粒子数|前中央値ms|後中央値ms|改善率|結果一致|\n|---|---|---:|---:|---:|---:|---|\n";
for(const row of paired.measurements)text+=`|${row.mode}|${row.space}|${row.count}|${row.before.medianMs.toFixed(3)}|${row.after.medianMs.toFixed(3)}|${row.improvementPercent.toFixed(1)}%|${row.equal?"一致":"不一致"}|\n`;
text+="\n## ブラウザ描画（変更後）\n\n640×360、DPR1、3回ウォームアップ＋20回。正確品質・Bloom有効の抜粋。FPSは実描画間隔から求めた平均、CPUは描画呼出しのCPU経過時間。GPU時間ではない。前測定のdrawSubmissionMsはCPU経過時間の重複値であり、フレーム時間比較には使用しない。\n\n|ブラウザ|mode|粒子数|CPU中央値ms|CPU p95ms|フレーム中央値ms|フレームp95ms|実描画FPS|\n|---|---|---:|---:|---:|---:|---:|---:|\n";
for(const browser of ["chrome","edge"]){const data=await read(browser+"-performance.json");for(const mode of ["2d","pixel","3d"])for(const count of [1000,10000,50000]){
    const row=data.conditions.find(item=>item.mode===mode&&item.count===count&&!item.light&&item.bloom);text+=`|${browser}|${mode}|${count}|${row.cpuMs.median.toFixed(2)}|${row.cpuMs.p95.toFixed(2)}|${row.frameMs.median.toFixed(2)}|${row.frameMs.p95.toFixed(2)}|${row.drawFps.toFixed(1)}|\n`;}}
text+="\n16.67ms/60FPSは参照目標。全条件での達成ではない。多粒子・並行負荷での低下を隠さず、軽量化提案と任意の品質調整を提供する。CPU時間が予算内でも、GC・ブラウザスケジューリング・他の試験によってFPSが低下する。最小保証ハードウェアの認定は別途必要。\n\n## バンドルと配信\n\n初期indexは226.72kB（ビルドgzip71.60kB）、遅延Threeは533.95kB（gzip132.75kB）。警告しきい値を引き上げていない。ThreeのWebGLRenderer/ShaderChunkの依存が共通チャンクに残る。両ブラウザでホーム時のThree未取得を確認し、GPU依存はエディタ開始時に読み込む。\n\n|ブラウザ|ホームJS転送（gzip前）|ホームJS転送（gzip後）|削減率|gzip後ホーム表示ms|エディタ開始ms|\n|---|---:|---:|---:|---:|---:|\n";
for(const browser of ["chrome","edge"]){const prior=await read(browser+"-load.json"),current=await read(browser+"-load-gzip.json"),sum=value=>value.home.scripts.reduce((total,item)=>total+item.encodedBytes,0),a=sum(prior),b=sum(current);
    text+=`|${browser}|${a}|${b}|${((1-b/a)*100).toFixed(1)}%|${current.home.appVisibleMs.toFixed(1)}|${current.editorMs.toFixed(1)}|\n`;}
text+="\nAI応答や秘密をgzip/キャッシュへ混入しない。静的ファイルだけを非同期で圧縮し、HEADとq=0を検証した。初回表示時間は単発の参考値であり改善保証ではない。全フレーム分布・p99・最大・16.67ms超過率・CPU内訳は元JSONを参照。GPU/VRAM・Reactコミット回数は未取得。\n";
await fs.writeFile(root+"PERFORMANCE.md",text,"utf8");
