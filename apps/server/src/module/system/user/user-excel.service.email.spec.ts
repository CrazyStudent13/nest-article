import * as ExcelJS from 'exceljs';
import { UserExcelService } from './user-excel.service';

const buildWorkbook = async (userName: string, email: string) => {
  const workbook = new ExcelJS.Workbook();
  const worksheet = workbook.addWorksheet('users');
  worksheet.addRow(['用户账号', '用户昵称', '用户邮箱']);
  worksheet.addRow([userName, '导入用户', email]);
  const buffer = await workbook.xlsx.writeBuffer();
  return { buffer: Buffer.from(buffer) } as Express.Multer.File;
};

describe('UserExcelService 邮箱归一化与唯一性', () => {
  const createService = () => {
    const userRepo = { findOne: jest.fn(), save: jest.fn() };
    const service = new UserExcelService(userRepo as any, {} as any);
    return { service, userRepo };
  };

  it('导入新用户时归一化邮箱并以归一化值入库', async () => {
    const { service, userRepo } = createService();
    userRepo.findOne.mockResolvedValueOnce(null).mockResolvedValueOnce(null);
    userRepo.save.mockResolvedValue({});

    const res = await service.importData(await buildWorkbook('import-user', ' Import@Example.COM '), false, {
      username: 'admin',
    } as any);

    expect(res.data.success).toBe(1);
    expect(userRepo.findOne).toHaveBeenNthCalledWith(2, {
      where: { email: 'import@example.com' },
      select: ['userId'],
    });
    expect(userRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({ email: 'import@example.com' }),
    );
  });

  it('导入新用户遇到不同大小写/空格的已占用邮箱时拒绝', async () => {
    const { service, userRepo } = createService();
    userRepo.findOne.mockResolvedValueOnce(null).mockResolvedValueOnce({ userId: 5 });

    const res = await service.importData(await buildWorkbook('import-user-2', ' USED@example.COM '), false, {
      username: 'admin',
    } as any);

    expect(res.data.success).toBe(0);
    expect(res.data.error).toBe(1);
    expect(res.data.details.errorData[0].error).toContain('已被其他账号使用');
    expect(userRepo.save).not.toHaveBeenCalled();
  });
});
