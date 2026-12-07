import type { VNProject, VNSaveSlot } from '../types/vn';
import { createStarterProject } from '../data/starterProject';

const PROJECT_STORAGE_KEY = 'layarkisah_project_v1';
const SAVES_STORAGE_KEY = 'layarkisah_saves_v1';

export function loadProject(): VNProject {
  if (typeof window === 'undefined') return createStarterProject();
  try {
    const raw = window.localStorage.getItem(PROJECT_STORAGE_KEY);
    if (!raw) return createStarterProject();
    const parsed = JSON.parse(raw) as VNProject;
    if (
      parsed &&
      typeof parsed.title === 'string' &&
      Array.isArray(parsed.scenes) &&
      parsed.scenes.length > 0 &&
      Array.isArray(parsed.characters) &&
      Array.isArray(parsed.backgrounds)
    ) {
      return parsed;
    }
    return createStarterProject();
  } catch {
    return createStarterProject();
  }
}

export function saveProject(project: VNProject): boolean {
  if (typeof window === 'undefined') return false;
  try {
    window.localStorage.setItem(PROJECT_STORAGE_KEY, JSON.stringify(project));
    return true;
  } catch {
    return false;
  }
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
