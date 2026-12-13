import { createClientFromRequest } from 'npm:@base44/sdk@0.8.40';

const TARGET_SCHOOL_IDENTIFIER = "ACHS";
const CORRECT_SCHOOL_ID = "0f7cdab7-4675-4091-9632-bfa8ad4c5adb";

export default async function(req: Request): Promise<Response> {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();
    if (!user) return Response.json({ error: "Unauthorized" }, { status: 401 });
    if (user.role !== "admin") return Response.json({ error: "Forbidden" }, { status: 403 });

    // 1) Find the SchoolAIConfig record with school_identifier "ACHS"
    const matches = await base44.asServiceRole.entities.SchoolAIConfig.filter({
      school_identifier: TARGET_SCHOOL_IDENTIFIER
    });

    if (!matches || matches.length === 0) {
      return Response.json(
        { success: false, error: `No SchoolAIConfig found for school_identifier "${TARGET_SCHOOL_IDENTIFIER}"` },
        { status: 404 }
      );
    }

    const record = matches[0];

    // 2) Update its school_id to the correct value
    const updated = await base44.asServiceRole.entities.SchoolAIConfig.update(record.id, {
      school_id: CORRECT_SCHOOL_ID
    });

    // 3) Return the updated record
    return Response.json({
      success: true,
      message: `school_id updated to ${CORRECT_SCHOOL_ID}`,
      record: updated
    });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
}