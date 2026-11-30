/**
 * story controller（任务 4.1：所有者过滤主路径）
 */
import { factories } from '@strapi/strapi';
import { applyCreateOwner, assertOwnership, scopedFind } from '../../../policies/owner-controller';

const UID = 'api::story.story';

export default factories.createCoreController(UID, ({ strapi }) => ({
  async find(ctx) {
    return scopedFind(this, strapi, UID, ctx);
  },
  async findOne(ctx) {
    await assertOwnership(strapi, UID, ctx, 'findOne');
    return super.findOne(ctx);
  },
  async create(ctx) {
    applyCreateOwner(ctx);
    return super.create(ctx);
  },
  async update(ctx) {
    await assertOwnership(strapi, UID, ctx, 'update');
    return super.update(ctx);
  },
  async delete(ctx) {
    await assertOwnership(strapi, UID, ctx, 'delete');
    return super.delete(ctx);
  },
}));
