import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';
import { Exclude } from 'class-transformer';
import { BaseEntity } from 'src/common/entities/base';
@Entity('sys_user', {
  comment: '用户信息表',
})
@Index('uniq_user_email', ['email'], { unique: true })
export class UserEntity extends BaseEntity {
  @PrimaryGeneratedColumn({ type: 'int', name: 'user_id', comment: '用户ID' })
  public userId: number;

  @Column({ type: 'varchar', name: 'user_name', length: 50, nullable: false, comment: '用户账号' })
  public userName: string;

  @Column({ type: 'varchar', name: 'nick_name', length: 50, nullable: false, comment: '用户昵称' })
  public nickName: string;

  //00系统用户
  @Column({ type: 'varchar', name: 'user_type', length: 2, default: '00', comment: '用户类型' })
  public userType: string;

  // 邮箱统一存小写去空格；空邮箱存 NULL，MySQL 唯一索引允许多个 NULL
  @Column({ type: 'varchar', name: 'email', length: 50, nullable: true, default: null, comment: '邮箱' })
  public email: string | null;

  @Column({ type: 'varchar', name: 'phonenumber', default: '', length: 11, comment: '手机号码' })
  public phonenumber: string;

  //0男 1女 2未知
  @Column({ type: 'char', name: 'sex', default: '0', length: 1, comment: '性别' })
  public sex: string;

  @Column({ type: 'varchar', name: 'avatar', default: '', comment: '头像地址' })
  public avatar: string;

  @Column({ type: 'varchar', name: 'signature', length: 50, default: '', comment: '个性签名' })
  public signature: string;

  // 个人空间隐私设置（JSON 文本：collect/follow/fans/like 是否公开，缺省全公开）
  @Column({ type: 'varchar', name: 'space_privacy', length: 255, nullable: true, default: null, comment: '个人空间隐私设置（JSON，缺省全公开）' })
  public spacePrivacy: string | null;

  @Exclude({ toPlainOnly: true }) // 输出屏蔽密码
  @Column({ type: 'varchar', length: 200, nullable: false, default: '', comment: '用户登录密码' })
  public password: string;

  @Column({ type: 'varchar', name: 'login_ip', length: 128, default: '', comment: '最后登录IP' })
  public loginIp: string;

  @Column({ type: 'timestamp', name: 'login_date', default: null, comment: '最后登录时间' })
  public loginDate: Date;

  // 停用原因/时间：账号被停用后无法登录，站内信收不到——登录拦截提示（ACCOUNT_DISABLED_CODE）
  // 在密码校验通过后回传这两个字段，由登录弹窗展示原因与申诉指引；启用时清空
  @Column({ type: 'varchar', name: 'stop_reason', length: 255, nullable: true, comment: '停用原因（登录拦截展示）' })
  public stopReason: string | null;

  @Column({ type: 'datetime', precision: 3, name: 'stop_time', nullable: true, comment: '停用时间（登录拦截展示）' })
  public stopTime: Date | null;
}
