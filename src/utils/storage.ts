import type { VNProject, VNSaveSlot } from '../types/vn';
import { createStarterProject } from '../data/starterProject';

const LEGACY_PROJECT_STORAGE_KEY = 'layarkisah_project_v1';
const PROJECTS_STORAGE_KEY = 'narrastory_projects_v1';
const ACTIVE_PROJECT_ID_KEY = 'narrastory_active_project_id_v1';
const SAVES_STORAGE_KEY = 'layarkisah_saves_v1';

function isValidProject(candidate: unknown): candidate is VNProject {
  if (!candidate || typeof candidate !== 'object') return false;
  const p = candidate as Partial<VNProject>;
  return (
    typeof p.id === 'string' &&
    p.id.length > 0 &&
    typeof p.title === 'string' &&
    Array.isArray(p.scenes) &&
    p.scenes.length > 0 &&
    Array.isArray(p.characters) &&
    Array.isArray(p.backgrounds)
  );
}

export function createBlankProject(options?: {
  title?: string;
  subtitle?: string;
  author?: string;
}): VNProject {
  const sceneId = createId('scene');
  const title = options?.title?.trim() || 'Novel Baru';
  const subtitle =
    options?.subtitle?.trim() ||
    'Proyek visual novel baru dengan karakter dan latar kosong.';
  const author = options?.author?.trim() || 'Narra Story';

  return {
    id: createId('novel'),
    title,
    subtitle,
    author,
    coverBackgroundId: '',
    startSceneId: sceneId,
    updatedAt: new Date().toISOString(),
    characters: [],
    backgrounds: [],
    scenes: [
      {
        id: sceneId,
        title: 'Babak 1: Pembuka',
        backgroundId: '',
        backgroundFilter: 'none',
        transition: 'fade',
        nextSceneId: null,
        choices: [],
        lines: [
          {
            id: createId('line'),
            speakerId: null,
            text: 'Mulai tulis narasi pembuka ceritamu di sini. Tambahkan karakter di tab Karakter dan latar tempat di tab Latar.',
            stageCharacters: [],
            effect: 'none',
          },
        ],
      },
    ],
  };
}

export function loadProjects(): VNProject[] {
  if (typeof window === 'undefined') return [createStarterProject()];
  try {
    const rawList = window.localStorage.getItem(PROJECTS_STORAGE_KEY);
    if (rawList) {
      const parsed = JSON.parse(rawList) as unknown;
      if (Array.isArray(parsed)) {
        const valid = parsed.filter(isValidProject);
        if (valid.length > 0) return valid;
      }
    }

    // Seamless migration from legacy single-project key
    const legacyRaw = window.localStorage.getItem(LEGACY_PROJECT_STORAGE_KEY);
    if (legacyRaw) {
      const parsedLegacy = JSON.parse(legacyRaw) as unknown;
      if (isValidProject(parsedLegacy)) {
        return [parsedLegacy];
      }
    }
    return [createStarterProject()];
  } catch {
    return [createStarterProject()];
  }
}

export function saveProjects(projects: VNProject[]): boolean {
  if (typeof window === 'undefined') return false;
  try {
    window.localStorage.setItem(PROJECTS_STORAGE_KEY, JSON.stringify(projects));
    return true;
  } catch {
    return false;
  }
}

export function loadActiveProjectId(projects: VNProject[]): string {
  const fallback = projects[0]?.id ?? '';
  if (typeof window === 'undefined') return fallback;
  try {
    const stored = window.localStorage.getItem(ACTIVE_PROJECT_ID_KEY);
    if (stored && projects.some((p) => p.id === stored)) {
      return stored;
    }
    return fallback;
  } catch {
    return fallback;
  }
}

export function saveActiveProjectId(projectId: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(ACTIVE_PROJECT_ID_KEY, projectId);
  } catch {
    // Ignore storage quota errors
  }
}

export function loadProject(): VNProject {
  const list = loadProjects();
  const activeId = loadActiveProjectId(list);
  return list.find((p) => p.id === activeId) ?? list[0] ?? createStarterProject();
}

export function saveProject(project: VNProject): boolean {
  const list = loadProjects();
  const exists = list.some((p) => p.id === project.id);
  const next = exists ? list.map((p) => (p.id === project.id ? project : p)) : [project, ...list];
  saveActiveProjectId(project.id);
  return saveProjects(next);
}

export function loadSaveSlots(): (VNSaveSlot | null)[] {
  const empty: (VNSaveSlot | null)[] = [null, null, null];
  if (typeof window === 'undefined') return empty;
  try {
    const raw = window.localStorage.getItem(SAVES_STORAGE_KEY);
    if (!raw) return empty;
    const parsed = JSON.parse(raw) as (VNSaveSlot | null)[];
    if (Array.isArray(parsed)) {
      return [parsed[0] ?? null, parsed[1] ?? null, parsed[2] ?? null];
    }
    return empty;
  } catch {
    return empty;
  }
}

export function persistSaveSlots(slots: (VNSaveSlot | null)[]): boolean {
  if (typeof window === 'undefined') return false;
  try {
    window.localStorage.setItem(SAVES_STORAGE_KEY, JSON.stringify(slots));
    return true;
  } catch {
    return false;
  }
}

export function exportProjectJson(project: VNProject) {
  const blob = new Blob([JSON.stringify(project, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const slug = project.title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
  a.href = url;
  a.download = `${slug || 'visual-novel'}.narrastory.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function readImageFileAsDataUrl(file: File, maxDimension = 1280): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Gagal membaca berkas gambar.'));
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      if (!result) {
        reject(new Error('Format gambar tidak valid.'));
        return;
      }

      // Preserve transparency for PNG/WebP
      const isPngLike = file.type === 'image/png' || file.type === 'image/webp';
      const img = new Image();
      img.onload = () => {
        const largest = Math.max(img.naturalWidth, img.naturalHeight);
        if (largest <= maxDimension) {
          resolve(result);
          return;
        }
        const scale = maxDimension / largest;
        const w = Math.max(1, Math.round(img.naturalWidth * scale));
        const h = Math.max(1, Math.round(img.naturalHeight * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(result);
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL(isPngLike ? 'image/png' : 'image/jpeg', 0.86));
      };
      img.onerror = () => resolve(result);
      img.src = result;
    };
    reader.readAsDataURL(file);
  });
}

export function createId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}
