/**
 * Хранилище файлов. Сейчас — папка на диске; в проде заменяется на облачное хранилище
 * (S3-совместимое) с тем же интерфейсом.
 */
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { config } from '../config.js';

export interface FileStorage {
  put(key: string, data: Buffer): Promise<void>;
  get(key: string): Promise<Buffer>;
  delete(key: string): Promise<void>;
}

class LocalStorage implements FileStorage {
  private root = resolve(config.STORAGE_DIR);

  private path(key: string) {
    if (!/^[a-z0-9/_-]+$/i.test(key)) throw new Error('bad storage key');
    return join(this.root, key);
  }

  async put(key: string, data: Buffer) {
    const p = this.path(key);
    await mkdir(dirname(p), { recursive: true });
    await writeFile(p, data);
  }

  async get(key: string) {
    return readFile(this.path(key));
  }

  async delete(key: string) {
    await rm(this.path(key), { force: true });
  }
}

export const storage: FileStorage = new LocalStorage();
