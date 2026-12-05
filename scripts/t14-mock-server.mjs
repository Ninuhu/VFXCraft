import { createProductServer } from "../server/index.mjs";
import { recipe } from "../tests/fixtures/aiRecipe.mjs";

// 本番ビルド＋実HTTP経路の検証専用。OpenAIや他の外部サービスを一切呼ばない。
createProductServer({ origins: ["http://127.0.0.1:5185"], provider: async ({ mode }) => recipe(mode) }).listen(5185, "127.0.0.1");
