export type QualityDecision = "high" | "recover" | null;
/** 実描画間隔の継続負荷を判定する。文書や品質設定値は変更せず、呼出側へ判断だけ返す。 */
export class PreviewQualityMonitor {
    private _start=0; private _sum=0; private _count=0; // 約1秒の測定窓
    private _high=0; private _low=0; private _lastNotice=-Infinity; // ヒステリシスと通知の抑制
    ////////////////////
    // 再生中の実描画だけを渡す。停止・非表示・時刻飛びの後はresetする。
    public sample(now:number,frameMs:number):QualityDecision {
        if(!Number.isFinite(now)||!Number.isFinite(frameMs)||frameMs<=0||frameMs>1000){this.reset();return null;}
        if(!this._start)this._start=now;this._sum+=frameMs;this._count++;
        if(now-this._start<1000||this._count<10)return null;
        const duration=now-this._start,mean=this._sum/this._count;this._start=now;this._sum=this._count=0;
        this._high=mean>25?this._high+duration:0;this._low=mean<19?this._low+duration:0;
        if(this._high>=2000&&now-this._lastNotice>=30000){this._lastNotice=now;this._high=0;return "high";}
        if(this._low>=5000){this._low=0;return "recover";}return null;
    }
    ////////////////////
    // 一時停止から再開した間隔を高負荷に数えない。通知の30秒抑制は保持する。
    public reset():void{this._start=this._sum=this._count=this._high=this._low=0;}
}
