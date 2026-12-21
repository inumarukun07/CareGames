import { z } from 'zod';
import { modes } from './model';
const amount = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const id = z.uuid();
const name = z.string().trim().min(1, 'Group name is required').max(80);
const settings = { budget: amount.positive(), names: z.array(name).min(2, 'Add at least two groups') };
const action = z.discriminatedUnion('type', [
  z.object({ type: z.literal('setup'), ...settings }),
  z.object({ type: z.literal('start'), ...settings }),
  z.object({ type: z.literal('open') }),
  z.object({ type: z.literal('opening-bid'), amount: amount.positive() }),
  z.object({ type: z.literal('bid'), groupId: id, amount }),
  z.object({ type: z.literal('close') }),
  z.object({ type: z.literal('next') }),
  z.object({ type: z.literal('undo'), saleId: id }),
  z.object({ type: z.literal('end') }),
  z.object({ type: z.literal('reset') }),
  z.object({ type: z.literal('rename'), groupId: id, name }),
  z.object({ type: z.literal('label'), target: id, label: z.string().trim().max(64) }),
  z.object({ type: z.literal('presentation'), mode: z.enum(modes), page: amount }),
]);
export const mutation = z.object({ sessionId: id, lotId: id.nullable(), version: amount, key: id, action });
export type Action = z.infer<typeof action>;
export type Mutation = z.infer<typeof mutation>;
