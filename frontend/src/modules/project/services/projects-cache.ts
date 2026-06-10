let _cache: Array<{ id: string; [k: string]: unknown }> = [];

export function setProjectsCache(list: Array<{ id: string; [k: string]: unknown }>): void {
  _cache = list;
}

export function getProjectsCache(): Array<{ id: string; [k: string]: unknown }> {
  return _cache;
}
