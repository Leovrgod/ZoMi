import type { ZomiApi } from "../shared/ipc";

declare global {
  interface Window {
    zomi: ZomiApi;
  }
}

export {};
