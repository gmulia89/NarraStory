/**
 * Security Rules Specification Verification Suite (Dirty Dozen Payloads)
 * Maps each adversarial payload from security_spec.md to the exact rule gates in firestore.rules.
 */

export interface DirtyDozenCase {
  id: number;
  name: string;
  operation: 'create' | 'update' | 'delete' | 'get' | 'list';
  path: string;
  auth: { uid: string; email_verified: boolean } | null;
  payload?: Record<string, unknown>;
  expectedResult: 'PERMISSION_DENIED';
  enforcedByGate: string;
}

export const DIRTY_DOZEN_PAYLOADS: DirtyDozenCase[] = [
  {
    id: 1,
    name: 'Unauthenticated Novel Create',
    operation: 'create',
    path: '/novels/evil-1',
    auth: null,
    payload: { id: 'evil-1', ownerId: 'anon', title: 'Test' },
    expectedResult: 'PERMISSION_DENIED',
    enforcedByGate: 'isVerifiedUser() requires request.auth != null',
  },
  {
    id: 2,
    name: 'Unverified Email Create',
    operation: 'create',
    path: '/novels/unverified-1',
    auth: { uid: 'user-1', email_verified: false },
    payload: { id: 'unverified-1', ownerId: 'user-1', title: 'Test' },
    expectedResult: 'PERMISSION_DENIED',
    enforcedByGate: 'isVerifiedUser() requires request.auth.token.email_verified == true',
  },
  {
    id: 3,
    name: 'Identity Spoofing on Create',
    operation: 'create',
    path: '/novels/spoof-1',
    auth: { uid: 'alice', email_verified: true },
    payload: { id: 'spoof-1', ownerId: 'bob', title: 'Spoofed' },
    expectedResult: 'PERMISSION_DENIED',
    enforcedByGate: 'isValidNovel(incoming(), novelId, request.auth.uid) enforces data.ownerId == expectedOwnerId',
  },
  {
    id: 4,
    name: 'Shadow Ghost Field Injection',
    operation: 'create',
    path: '/novels/ghost-1',
    auth: { uid: 'alice', email_verified: true },
    payload: { id: 'ghost-1', ownerId: 'alice', isFeatured: true },
    expectedResult: 'PERMISSION_DENIED',
    enforcedByGate: 'data.keys().hasOnly([...]) rejects undeclared ghost keys',
  },
  {
    id: 5,
    name: 'ID Poisoning',
    operation: 'create',
    path: '/novels/bad..id$hack',
    auth: { uid: 'alice', email_verified: true },
    payload: { id: 'bad..id$hack', ownerId: 'alice' },
    expectedResult: 'PERMISSION_DENIED',
    enforcedByGate: 'isValidId(novelId) matches ^[a-zA-Z0-9_\\-]+$ with size <= 128',
  },
  {
    id: 6,
    name: 'Client Timestamp Forgery',
    operation: 'create',
    path: '/novels/time-1',
    auth: { uid: 'alice', email_verified: true },
    payload: { id: 'time-1', ownerId: 'alice', createdAt: '2020-01-01T00:00:00Z' },
    expectedResult: 'PERMISSION_DENIED',
    enforcedByGate: 'incoming().createdAt == request.time && incoming().updatedAt == request.time',
  },
  {
    id: 7,
    name: 'Non-Owner Metadata Update',
    operation: 'update',
    path: '/novels/alice-novel',
    auth: { uid: 'bob', email_verified: true },
    payload: { title: 'Hijacked Title' },
    expectedResult: 'PERMISSION_DENIED',
    enforcedByGate: 'Action 1 requires existing().ownerId == request.auth.uid',
  },
  {
    id: 8,
    name: 'Value Poisoning on Update',
    operation: 'update',
    path: '/novels/alice-novel',
    auth: { uid: 'alice', email_verified: true },
    payload: { title: 'x'.repeat(200) },
    expectedResult: 'PERMISSION_DENIED',
    enforcedByGate: 'isValidNovel wraps entire allow update and enforces title.size() <= 120',
  },
  {
    id: 9,
    name: 'Orphaned Scene Write',
    operation: 'create',
    path: '/novels/nonexistent/scenes/s1',
    auth: { uid: 'alice', email_verified: true },
    payload: { id: 's1', novelId: 'nonexistent', ownerId: 'alice' },
    expectedResult: 'PERMISSION_DENIED',
    enforcedByGate: 'parentNovelAfterExists() && parentNovelAfter().ownerId == request.auth.uid',
  },
  {
    id: 10,
    name: 'Cross-Owner Scene Injection',
    operation: 'create',
    path: '/novels/alice-novel/scenes/injected',
    auth: { uid: 'bob', email_verified: true },
    payload: { id: 'injected', novelId: 'alice-novel', ownerId: 'bob' },
    expectedResult: 'PERMISSION_DENIED',
    enforcedByGate: 'parentNovelAfter().ownerId == request.auth.uid fails because parent owner is alice',
  },
  {
    id: 11,
    name: 'Non-Atomic Like Inflation',
    operation: 'update',
    path: '/novels/alice-novel',
    auth: { uid: 'bob', email_verified: true },
    payload: { likesCount: 99 },
    expectedResult: 'PERMISSION_DENIED',
    enforcedByGate: 'Action 2 enforces likesCount == existing().likesCount + 1 && existsAfter(/likes/bob)',
  },
  {
    id: 12,
    name: 'Unlisted Novel Scraping',
    operation: 'list',
    path: '/novels',
    auth: null,
    expectedResult: 'PERMISSION_DENIED',
    enforcedByGate: 'allow list requires existing().status == published || owner match',
  },
];
