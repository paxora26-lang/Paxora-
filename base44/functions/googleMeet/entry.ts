import { createClientFromRequest } from 'npm:@base44/sdk@0.8.40';

const CONNECTOR_ID = '6a7a09ac9f24188eea1c94ff';

export default async function(req) {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });

    const body = await req.json();
    const action = body.action || 'create';

    // Get the current app user's Google OAuth connection
    let accessToken;
    try {
      const conn = await base44.asServiceRole.connectors.getCurrentAppUserConnection(CONNECTOR_ID);
      accessToken = conn.accessToken;
    } catch {
      return Response.json({ error: 'not_connected' }, { status: 401 });
    }

    // Connection status check only
    if (action === 'status') {
      return Response.json({ connected: true });
    }

    // Create a Google Calendar event with Google Meet conferencing
    const { title, scheduled_date, scheduled_time, duration_minutes, description } = body;

    const dateStr = scheduled_date || new Date().toISOString().split('T')[0];
    const timeStr = scheduled_time || '10:00';
    const startDateTime = new Date(`${dateStr}T${timeStr}:00`);
    const duration = duration_minutes || 60;
    const endDateTime = new Date(startDateTime.getTime() + duration * 60000);

    const event = {
      summary: title || 'Google Meet Session',
      description: description || '',
      start: { dateTime: startDateTime.toISOString() },
      end: { dateTime: endDateTime.toISOString() },
      conferenceData: {
        createRequest: {
          requestId: `${user.id}-${Date.now()}`,
          conferenceSolutionKey: { type: 'hangoutsMeet' }
        }
      }
    };

    const response = await fetch(
      'https://www.googleapis.com/calendar/v3/calendars/primary/events?conferenceDataVersion=1',
      {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${accessToken}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(event)
      }
    );

    if (!response.ok) {
      const errText = await response.text();
      return Response.json({ error: 'google_api_error', details: errText }, { status: 502 });
    }

    const data = await response.json();

    // Extract the Google Meet URL from conference data entry points
    let meetUrl = null;
    if (data.conferenceData?.entryPoints) {
      const videoEntry = data.conferenceData.entryPoints.find(e => e.entryPointType === 'video');
      if (videoEntry) meetUrl = videoEntry.uri;
    }
    // Fallback: hangoutLink
    if (!meetUrl && data.hangoutLink) {
      meetUrl = data.hangoutLink;
    }

    return Response.json({ meet_url: meetUrl, event_id: data.id });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
}