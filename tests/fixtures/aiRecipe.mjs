// 有料通信を行わないテスト専用の、両モードで有効な構造化応答。
export function recipe(mode = "2d") {
    return { summary: "Fixture proposal", warnings: [], mode, durationUs: 4000000, layers: [{ name: "Fixture layer", parentIndex: null,
        position: mode === "2d" ? [320, 240] : [0, 0, 0], rotation: mode === "2d" ? 0 : [0, 0, 0, 1], size: mode === "2d" ? [1, 1] : [1, 1, 1],
        startUs: 0, endUs: 4000000, emission: "continuous", amount: 10, lifetimeUs: 1000000, speed: 2,
        direction: mode === "2d" ? 270 : [0, 1, 0], acceleration: mode === "2d" ? [0, 0] : [0, 0, 0], space: "local", seed: 1,
        billboard: "camera", color: [1, .2, .4], opacity: .8, blend: "normal", bloomStrength: 1, layerColor: [1, 1, 1], layerOpacity: 1,
        shape: mode === "2d" ? { kind: "point", radius: 0, width: 0, height: 0 } : "point", lifetime: { colors: [], alphas: [] }, spatial: { colors: [], alphas: [] }, keys: [] }] };
}
