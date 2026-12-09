import { Injectable } from '@nestjs/common';
import { ConfigService as NestConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, FindManyOptions, In } from 'typeorm';
import { ResultData } from 'src/common/utils/result';
import { SysMenuEntity } from './entities/menu.entity';
import { SysRoleWithMenuEntity } from '../role/entities/role-width-menu.entity';
import { SysUserWithRoleEntity } from '../user/entities/user-width-role.entity';
import { CreateMenuDto, UpdateMenuDto, ListDeptDto } from './dto/index';
import { ListToTree, Uniq } from 'src/common/utils/index';
import { applyLike } from 'src/common/query';
import { buildMenus } from './utils';
import { RedisService } from 'src/module/common/redis/redis.service';
import { CacheEnum } from 'src/common/enum/index';
@Injectable()
export class MenuService {
  constructor(
    @InjectRepository(SysMenuEntity)
    private readonly sysMenuEntityRep: Repository<SysMenuEntity>,
    @InjectRepository(SysRoleWithMenuEntity)
    private readonly sysRoleWithMenuEntityRep: Repository<SysRoleWithMenuEntity>,
    @InjectRepository(SysUserWithRoleEntity)
    private readonly sysUserWithRoleEntityRep: Repository<SysUserWithRoleEntity>,
    private readonly redisService: RedisService,
    private readonly nestConfigService: NestConfigService,
  ) {}

  async create(createMenuDto: CreateMenuDto) {
    const res = await this.sysMenuEntityRep.save(createMenuDto);
    return ResultData.ok(res);
  }

  async findAll(query: ListDeptDto) {
    const entity = this.sysMenuEntityRep.createQueryBuilder('entity');
    entity.where('entity.delFlag = :delFlag', { delFlag: '0' });

    applyLike(entity, 'entity.menuName', query.menuName);
    if (query.status) {
      entity.andWhere('entity.status = :status', { status: query.status });
    }
    entity.orderBy('entity.orderNum', 'ASC');

    const res = await entity.getMany();
    return ResultData.ok(res);
  }

  async treeSelect() {
    const res = await this.sysMenuEntityRep.find({
      where: {
        delFlag: '0',
      },
      order: {
        orderNum: 'ASC',
      },
    });
    const tree = ListToTree(
      res,
      (m) => m.menuId,
      (m) => m.menuName,
    );
    return ResultData.ok(tree);
  }

  async roleMenuTreeselect(roleId: number): Promise<any> {
    const res = await this.sysMenuEntityRep.find({
      where: {
        delFlag: '0',
      },
      order: {
        orderNum: 'ASC',
        parentId: 'ASC',
      },
    });
    const tree = ListToTree(
      res,
      (m) => m.menuId,
      (m) => m.menuName,
    );
    const menuIds = await this.sysRoleWithMenuEntityRep.find({
      where: { roleId: roleId },
      select: ['menuId'],
    });
    const checkedKeys = menuIds.map((item) => {
      return item.menuId;
    });
    return ResultData.ok({
      menus: tree,
      checkedKeys: checkedKeys,
    });
  }

  async findOne(menuId: number) {
    const res = await this.sysMenuEntityRep.findOne({
      where: {
        delFlag: '0',
        menuId: menuId,
      },
    });
    return ResultData.ok(res);
  }

  async update(updateMenuDto: UpdateMenuDto) {
    const res = await this.sysMenuEntityRep.update({ menuId: updateMenuDto.menuId }, updateMenuDto);

    // 清除所有用户的菜单缓存
    await this.clearAllMenuCache();

    return ResultData.ok(res);
  }

  async remove(menuId: number) {
    const data = await this.sysMenuEntityRep.update(
      { menuId: menuId },
      {
        delFlag: '1',
      },
    );

    // 清除所有用户的菜单缓存
    await this.clearAllMenuCache();

    return ResultData.ok(data);
  }

  /**
   * 清除所有用户的菜单缓存
   */
  async clearAllMenuCache() {
    try {
      // 获取所有以 sys_menu: 开头的键
      const keys = await this.redisService.keys(`${CacheEnum.SYS_MENU_KEY}*`);
      if (keys && keys.length > 0) {
        await this.redisService.del(keys);
      }
    } catch (error) {
      console.error('清除所有菜单缓存失败:', error);
    }
  }

  async findMany(where: FindManyOptions<SysMenuEntity>) {
    return await this.sysMenuEntityRep.find(where);
  }

  /**
   * 根据用户ID查询菜单
   *
   * @param userId 用户ID
   * @return 菜单列表
   */
  async getMenuListByUserId(userId: number) {
    // 尝试从缓存中获取
    const cacheKey = `${CacheEnum.SYS_MENU_KEY}${userId}`;
    const cachedMenus = await this.redisService.get(cacheKey);

    if (cachedMenus) {
      return cachedMenus;
    }

    let menuWidthRoleList = [];
    // 用户→角色关联在本模块直接查（原经 UserService.getRoleIds，@Global 拆除后不再反向依赖 UserModule 成环）
    const userWithRoles = await this.sysUserWithRoleEntityRep.find({
      where: { userId: In([userId]) },
      select: ['roleId'],
    });
    const roleIds = Uniq(userWithRoles.map((item) => item.roleId));
    if (roleIds.includes(1)) {
      // 超管roleId=1，所有菜单权限
      menuWidthRoleList = await this.sysMenuEntityRep.find({
        where: {
          delFlag: '0',
          status: '0',
        },
        select: ['menuId'],
      });
    } else {
      // 查询角色绑定的菜单
      menuWidthRoleList = await this.sysRoleWithMenuEntityRep.find({
        where: { roleId: In(roleIds) },
        select: ['menuId'],
      });
    }
    // 菜单Id去重
    const menuIds = Uniq(menuWidthRoleList.map((item) => item.menuId));
    // 菜单列表
    const menuList = await this.sysMenuEntityRep.find({
      where: {
        delFlag: '0',
        status: '0',
        menuId: In(menuIds),
      },
      order: {
        orderNum: 'ASC',
      },
    });
    // 构建前端需要的菜单树：外链菜单的相对 path 在此按站点地址补全（种子不再写死 localhost）
    const siteBaseUrl = this.nestConfigService.get<string>('app.clientBaseUrl') || '';
    const menuTree = buildMenus(menuList, siteBaseUrl);

    // 将结果存入缓存，设置过期时间为30分钟
    await this.redisService.set(cacheKey, menuTree, 1800);

    return menuTree;
  }
}
