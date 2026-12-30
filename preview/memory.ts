// esbuild injects this storage only in the standalone preview. The sandboxed viewer cannot use Web Storage.
const draft = new Map<string, string>();
export const sessionStorage = {
  getItem: (key: string) => draft.get(key) ?? null,
  setItem: (key: string, value: string) => {
    draft.set(key, value);
  },
  removeItem: (key: string) => {
    draft.delete(key);
  },
};
