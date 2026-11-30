import fs from 'fs';
import os from 'os';
import path from 'path';
import { LocalFileStorage } from './local-file-storage.service';

/**
 * 本地文件存储落盘扩展名安全测试：
 * - 扩展名取自 originalname 并转小写，与上传白名单校验对象一致
 * - 伪造 mimetype（如 image/svg+xml、text/html）不得落地 .svg/.html
 */
describe('LocalFileStorage', () => {
  let tempRoot: string;
  let storage: LocalFileStorage;
  let cwdSpy: jest.SpyInstance;

  beforeEach(() => {
    tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'nest-local-storage-'));
    cwdSpy = jest.spyOn(process, 'cwd').mockReturnValue(tempRoot);
    const configService = {
      get: jest.fn((key: string, defaultVal?: string) => {
        if (key === 'app.file.location') return '.';
        if (key === 'app.file.serveRoot') return defaultVal ?? '/profile';
        return defaultVal;
      }),
    };
    storage = new LocalFileStorage(configService as any);
  });

  afterEach(() => {
    cwdSpy.mockRestore();
    fs.rmSync(tempRoot, { recursive: true, force: true });
  });

  it('扩展名取自 originalname 并转小写，忽略伪造的 image/svg+xml 或 text/html mimetype', async () => {
    const svgSpoof = await storage.uploadFile(Buffer.from('fake'), 'avatar.PNG', 'image/svg+xml', 'upload/test');
    expect(svgSpoof.newFileName.endsWith('.png')).toBe(true);
    expect(svgSpoof.newFileName.endsWith('.svg')).toBe(false);
    expect(fs.existsSync(path.join(tempRoot, 'upload/test', svgSpoof.newFileName))).toBe(true);

    const htmlSpoof = await storage.uploadFile(Buffer.from('fake'), 'cover.JpEg', 'text/html', 'upload/test');
    expect(htmlSpoof.newFileName.endsWith('.jpeg')).toBe(true);
    expect(htmlSpoof.newFileName.endsWith('.html')).toBe(false);
    expect(fs.existsSync(path.join(tempRoot, 'upload/test', htmlSpoof.newFileName))).toBe(true);
  });
});
