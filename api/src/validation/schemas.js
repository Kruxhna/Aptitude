const { z } = require('zod');

const objectIdSchema = z.string().trim().regex(/^[a-fA-F0-9]{24}$/, 'Invalid object ID');

const ianaTimezoneSchema = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .refine((tz) => {
    try {
      Intl.DateTimeFormat(undefined, { timeZone: tz });
      return true;
    } catch {
      return false;
    }
  }, 'Invalid IANA timezone');

const nonEmptyString = (max = 200) => z.string().trim().min(1).max(max);
const optionalEmptyBody = z.object({}).optional().default({});
const answerSchema = z.union([z.number().finite(), z.string(), z.null()]);

const sprintResponseSchema = z.object({
  questionId: nonEmptyString(100),
  answer: answerSchema,
  timeMs: z.number().finite().min(0).max(600000),
});

const sprintSubmitSchema = z.object({
  sprintId: nonEmptyString(200),
  sprintType: z.enum(['quick', 'standard', 'deep']).optional(),
  mode: z.enum(['learn', 'test', 'battle']).optional(),
  nodeId: nonEmptyString(200).nullable().optional(),
  responses: z.array(sprintResponseSchema).min(1).max(100),
  timeTotalMs: z.number().finite().min(0).max(3600000).optional(),
});

const sprintHintSchema = z.object({
  sprintId: nonEmptyString(200),
  questionId: nonEmptyString(100),
  level: z.union([z.literal(1), z.literal(2), z.literal(3)]),
});

const sprintCheckSchema = z.object({
  sprintId: nonEmptyString(200),
  questionId: nonEmptyString(100),
  answer: answerSchema,
});

const shopItemSchema = z.object({
  itemId: nonEmptyString(64),
  quantity: z.number().int().min(1).max(20).optional(),
});

const placementAnswerSchema = z.object({
  questionId: nonEmptyString(100),
  selectedIndex: z.number().int().min(0).max(100),
  timeMs: z.number().finite().min(0).max(600000).optional(),
});

const placementSubmitSchema = z.object({
  sessionId: nonEmptyString(200),
  answers: z.array(placementAnswerSchema).min(1).max(100),
});

const goalsSchema = z.object({
  dailyGoal: z.union([z.literal(10), z.literal(20), z.literal(30)]),
});

const preferencesSchema = z
  .object({
    hapticsEnabled: z.boolean().optional(),
    soundEnabled: z.boolean().optional(),
    soundVolume: z.number().finite().min(0).max(100).optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: 'At least one preference must be provided',
  });

const socialOptOutSchema = z
  .object({
    friendLeaderboard: z.boolean().optional(),
    battles: z.boolean().optional(),
    clubVisibility: z.boolean().optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, {
    message: 'At least one social opt-out field must be provided',
  });

const updateProfileSchema = z
  .object({
    displayName: z.string().trim().min(2).max(40).optional(),
    timezone: ianaTimezoneSchema.optional(),
    dailyGoal: z.union([z.literal(10), z.literal(20), z.literal(30)]).optional(),
    socialOptOut: socialOptOutSchema.optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, {
    message: 'At least one profile field must be provided',
  });

const friendIdentifierSchema = z.object({ identifier: nonEmptyString(200) });
const friendRequestSchema = z.object({ friendRequestId: objectIdSchema });
const mascotCostumeSchema = z.object({
  costumeId: nonEmptyString(100).optional(),
  itemId: nonEmptyString(100).optional(),
}).refine((value) => value.costumeId || value.itemId, {
  message: 'costumeId is required',
  path: ['costumeId'],
});
const mascotEquipSchema = z.object({ costumeId: nonEmptyString(100) });
const pushTokenSchema = z.object({
  pushToken: nonEmptyString(500),
  platform: z.enum(['ios', 'android', 'web']).optional(),
});

const registerSchema = z.object({
  displayName: z
    .string({ required_error: 'Display name is required' })
    .trim()
    .min(1, 'Display name is required')
    .max(50, 'Display name must be 50 characters or fewer'),
  email: z
    .string({ required_error: 'Email is required' })
    .trim()
    .toLowerCase()
    .email('Enter a valid email address'),
  password: z
    .string({ required_error: 'Password is required' })
    .min(8, 'Password must be at least 8 characters')
    .max(72, 'Password must be 72 characters or fewer'),
});

const loginSchema = z.object({
  email: z
    .string({ required_error: 'Email is required' })
    .trim()
    .toLowerCase()
    .email('Enter a valid email address'),
  password: z.string({ required_error: 'Password is required' }).min(1, 'Password is required').max(72),
});

module.exports = {
  z,
  objectIdSchema,
  ianaTimezoneSchema,
  sprintSubmitSchema,
  sprintHintSchema,
  sprintCheckSchema,
  shopItemSchema,
  placementSubmitSchema,
  goalsSchema,
  optionalEmptyBody,
  preferencesSchema,
  updateProfileSchema,
  friendIdentifierSchema,
  friendRequestSchema,
  mascotCostumeSchema,
  mascotEquipSchema,
  pushTokenSchema,
  registerSchema,
  loginSchema,
};
