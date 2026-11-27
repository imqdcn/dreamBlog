/**
 * story router
 */
import { factories } from '@strapi/strapi';

export default factories.createCoreRouter('api::story.story', {
  config: {
    find: { policies: ['global::password-changed'] },
    findOne: { policies: ['global::password-changed'] },
    create: { policies: ['global::password-changed'] },
    update: { policies: ['global::password-changed'] },
    delete: { policies: ['global::password-changed'] },
  },
});
