import type { FilePurpose, StoredFile } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { prisma } from '../db.js';
import { AppError } from '../lib/errors.js';
import { decrypt, encrypt } from '../lib/crypto.js';
import { storage } from '../providers/storage.js';

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

const allowed: Record<FilePurpose, string[]> = {
  tour_photo: ['image/jpeg', 'image/png', 'image/webp', 'image/heic'],
  operator_document: ['application/pdf', 'image/jpeg', 'image/png', 'image/heic'],
  chat_attachment: ['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/heic'],
};

/** Документы операторов и вложения чата (там бывают фото паспортов) хранятся зашифрованными. */
const encryptedPurposes: FilePurpose[] = ['operator_document', 'chat_attachment'];

/** Проверяем «магические байты», а не только заявленный тип: подменённый файл не пройдёт. */
function sniff(data: Buffer): string | null {
  if (data.subarray(0, 4).toString() === '%PDF') return 'application/pdf';
  if (data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return 'image/jpeg';
  if (data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (data.subarray(0, 4).toString() === 'RIFF' && data.subarray(8, 12).toString() === 'WEBP') return 'image/webp';
  if (data.subarray(4, 12).toString().startsWith('ftyphei') || data.subarray(4, 12).toString().startsWith('ftypmif')) return 'image/heic';
  return null;
}

export async function saveUpload(ownerUserId: string, purpose: FilePurpose, data: Buffer): Promise<StoredFile> {
  if (data.length === 0) throw new AppError('VALIDATION');
  if (data.length > MAX_UPLOAD_BYTES) throw new AppError('FILE_TOO_LARGE', 413);
  const mime = sniff(data);
  if (!mime || !allowed[purpose].includes(mime)) throw new AppError('FILE_TYPE_NOT_ALLOWED', 415);
  const id = randomUUID();
  const storageKey = `${purpose}/${id.slice(0, 2)}/${id}`;
  const isEncrypted = encryptedPurposes.includes(purpose);
  await storage.put(storageKey, isEncrypted ? encrypt(data) : data);
  return prisma.storedFile.create({
    data: { id, ownerUserId, purpose, storageKey, mime, sizeBytes: data.length, encrypted: isEncrypted },
  });
}

export async function readFileContent(file: StoredFile): Promise<Buffer> {
  const raw = await storage.get(file.storageKey);
  return file.encrypted ? decrypt(raw) : raw;
}

export async function deleteStoredFile(file: StoredFile) {
  await storage.delete(file.storageKey);
  await prisma.storedFile.update({ where: { id: file.id }, data: { deletedAt: new Date() } });
}

/** Проверяет, что файлы загружены этим пользователем, для этой цели и ещё нигде не использованы. */
export async function claimFiles(ownerUserId: string, purpose: FilePurpose, ids: string[]): Promise<StoredFile[]> {
  if (ids.length === 0) return [];
  const files = await prisma.storedFile.findMany({ where: { id: { in: ids }, ownerUserId, purpose, deletedAt: null } });
  if (files.length !== new Set(ids).size) throw new AppError('VALIDATION', 400, { field: 'fileIds' });
  return ids.map((id) => files.find((f) => f.id === id)!);
}

export function fileUrl(fileId: string) {
  return `/api/v1/files/${fileId}`;
}
