import { errors } from '@strapi/utils';
import { validateTags } from './tags';
import { ENTRY_STATUSES, EntryType, emotionSetFor, isEntryType } from './emotion-sets';

function fail(field: string, message: string): never {
  throw new errors.ValidationError(`Invalid field "${field}": ${message}`, {
    errors: [{ path: [field], message }],
  });
}

export type WriteAction = 'create' | 'update';

/**
 * 校验 Dream 写入载荷（原地规整并返回同一对象）。
 * - 仅当 data.tags !== undefined 时校验 tags，并写回 trim 后的值。
 * - create 时补默认值 tags:[] 与 isFavorite:false（覆盖 MCP_Server 创建路径，需求 16.5）。
 * - update 不补默认值。
 */
export function validateDreamWrite<T extends Record<string, any>>(data: T, action: WriteAction): T {
  if (data === null || typeof data !== 'object') return data;
  const d = data as Record<string, any>;

  if (d.entryType !== undefined && !isEntryType(d.entryType)) {
    fail('entryType', 'must be one of dream, mood, diary');
  }
  if (d.status !== undefined && !(ENTRY_STATUSES as readonly string[]).includes(d.status)) {
    fail('status', 'must be one of pending, confirmed');
  }
  // 未提供 entryType 时（create 默认 dream；update 无法得知原类型）按 dream 兜底比对 emotion。
  const entryType: EntryType = d.entryType ?? 'dream';
  if (d.entryType !== undefined && d.entryType !== 'dream' && d.clarity != null) {
    fail('clarity', 'clarity only applies to entryType dream');
  }
  if (d.emotion !== undefined && d.emotion !== null && !emotionSetFor(entryType).includes(d.emotion)) {
    fail('emotion', `invalid emotion for entryType ${entryType}`);
  }

  if (d.tags !== undefined) {
    d.tags = validateTags(d.tags);
  } else if (action === 'create') {
    d.tags = [];
  }

  if (action === 'create' && (d.isFavorite === undefined || d.isFavorite === null)) {
    d.isFavorite = false;
  }
  return data;
}
