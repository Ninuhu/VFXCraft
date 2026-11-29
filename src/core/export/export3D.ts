import type { Project } from "../document/model.ts";
import { validateProject } from "../document/validateDocument.ts";
import { DEFAULT_PREVIEW } from "../materials/materialEvaluation.ts";

export const EXPORT_3D_VERSION = 1; // .vcr論理版から独立した公開契約
export const EXPORT_COORDINATES = { handedness: "right",up: "+Y",forward: "-Z",lengthUnit: "world-unit",timeUnit: "microsecond",angleUnit: "degree",quaternion: "xyzw",vectors: "column",transform: "parent*T*R*S",colorSpace: "linear-srgb",alpha: "straight" } as const;

////////////////////
// 実際のレイヤーから到達する材質と素材だけを抽出し、編集用データを公開DTOへ混入させない。
export function exportEffect3D(input: Project, loop: boolean) {
    const project = validateProject(input); // 公開呼出しでも参照・循環・未知項目を検証
    if (project.mode !== "3d" || typeof loop !== "boolean") throw new RangeError("3D JSONは3Dプロジェクト専用です。");
    const emitters = project.emitters.filter((emitter) => project.layers.some((layer) => layer.content.kind === "emitter" && layer.content.emitterId.toLowerCase() === emitter.id.toLowerCase()));
    const materials = project.materials.filter((material) => emitters.some((emitter) => emitter.materialId.toLowerCase() === material.id.toLowerCase()));
    const assets = project.assets.filter((asset) => materials.some((material) => material.textureAssetId?.toLowerCase() === asset.id.toLowerCase()));
    return {
        format: "VFXCraftEffect3D" as const,version: EXPORT_3D_VERSION,name: project.name,productionFps: project.productionFps,durationUs: project.durationUs,loop,
        coordinates: EXPORT_COORDINATES,
        requiredFeatures: ["point-emitter","continuous-burst","analytic-motion","birth-parameter-sampling","linear-step-slerp","hierarchy-trs-tint","camera-world-y-billboard","global-center-depth-sort","normal-additive-multiply","gradient-lifetime-radial","selective-bloom"],
        layers: project.layers.map((layer) => ({ id: layer.id,name: layer.name,parent: layer.parentId,order: layer.order,visible: layer.isVisible,emissionStartUs: layer.startUs,emissionEndUs: layer.emissionEndUs ?? null,transform: { translation: [...layer.values.position],rotation: [...layer.values.rotation],scale: [...layer.values.size] },tint: [...layer.values.color],opacity: layer.values.opacity,emitter: layer.content.kind === "emitter" ? layer.content.emitterId : null })),
        emitters: emitters.map((emitter) => ({ id: emitter.id,material: emitter.materialId,emission: structuredClone(emitter.emission),lifetimeUs: emitter.lifetimeUs,particle: structuredClone(emitter.particle3d!) })),
        materials: materials.map((material) => ({ id: material.id,baseColor: [...material.color],blend: material.blend,texture: material.textureAssetId,appearance: material.appearance ? structuredClone(material.appearance) : null,legacyGradient: structuredClone(material.gradient),legacyBloom: material.hasBloom })),
        animations: project.tracks.map((track) => ({ layer: track.layerId,property: track.property,defaultInterpolation: track.interpolation,beforeFirst: track.beforeFirst ?? "hold",timeOrigin: "layer-emission-start" as const,keys: track.keys.map((key) => ({ timeUs: key.offsetUs,value: structuredClone(key.value),interpolation: key.interpolation ?? track.interpolation })) })),
        bloom: structuredClone((project.preview ?? DEFAULT_PREVIEW).bloom),
        assets: assets.map((asset) => ({ id: asset.id,name: asset.name,mediaType: asset.mediaType,width: asset.width,height: asset.height,path: "assets/"+asset.id.toLowerCase()+({ "image/png": ".png","image/jpeg": ".jpg","image/webp": ".webp" }[asset.mediaType]) })),
    };
}
export type Effect3D = ReturnType<typeof exportEffect3D>;
