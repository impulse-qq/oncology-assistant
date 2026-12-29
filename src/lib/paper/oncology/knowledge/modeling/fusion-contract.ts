import { z } from "zod";

const decision = {
	at: z.iso.datetime(),
	reason: z.string().trim().min(1).max(1000),
};
export const fusionSchema = z
	.strictObject({
		...decision,
		id: z.uuid(),
		left: z.uuid(),
		right: z.uuid(),
		action: z.enum(["merge", "separate"]),
		retired: z.strictObject(decision).optional(),
	})
	.refine((f) => f.left !== f.right);
export type Fusion = z.infer<typeof fusionSchema>;
