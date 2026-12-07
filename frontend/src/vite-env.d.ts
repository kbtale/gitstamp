/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_GITHUB_APP_CLIENT_ID?: string;
  readonly VITE_GITHUB_APP_SLUG?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
