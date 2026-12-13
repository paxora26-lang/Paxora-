import React, { useState, useEffect } from 'react';
import { useParams, Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { superAdmin } from '@/lib/superAdminClient';
import { callAI } from '@/lib/superAdminAI';
import { usePlatformAuth } from '@/lib/platformAuth.jsx';
import { ArrowLeft, Bot, RefreshCw, Zap, Mail, Send, Link2, Smartphone } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { toast } from 'sonner';
import AISchoolStatusCard from '@/components/superadmin/AISchoolStatusCard';
import AIJobQueueTable from '@/components/superadmin/AIJobQueueTable';
import AILogViewer from '@/components/superadmin/AILogViewer';
import PageHeader from '@/components/shared/PageHeader';

export default function AISchoolDetail() {
  const { schoolId } = useParams();
  const { platformUser } = usePlatformAuth();
  const queryClient = useQueryClient();
  const [acting, setActing] = useState(null);
  const [agentSlug, setAgentSlug] = useState('');
  const [gmailConnectorId, setGmailConnectorId] = useState('');
  const [httpsmsApiKey, setHttpsmsApiKey] = useState('');
  const [httpsmsFromNumber, setHttpsmsFromNumber] = useState('');

  const { data, isLoading } = useQuery({
    queryKey: ['ai-school-detail', schoolId],
    queryFn: async () => {
      const schools = await superAdmin.entities.School.filter({ id: schoolId });
      const school = schools[0];
      const identifier = school?.school_identifier;

      // Config/status may carry the Supabase UUID as school_id instead of
      // the Base44 entity ID — fall back to school_identifier matching.
      let configs = await superAdmin.entities.SchoolAIConfig.filter({ school_id: schoolId });
      if (configs.length === 0 && identifier) {
        configs = await superAdmin.entities.SchoolAIConfig.filter({ school_identifier: identifier });
      }
      let statuses = await superAdmin.entities.SchoolAIStatus.filter({ school_id: schoolId });
      if (statuses.length === 0 && identifier) {
        statuses = await superAdmin.entities.SchoolAIStatus.filter({ school_identifier: identifier });
      }

      const [jobs, logs, notifications] = await Promise.all([
        superAdmin.entities.AIJob.filter({ school_id: schoolId }, '-created_time', 50),
        superAdmin.entities.AILog.filter({ school_id: schoolId }, '-timestamp', 30),
        superAdmin.entities.NotificationJob.filter({ school_id: schoolId }, '-created_date', 30),
      ]);
      return {
        school,
        config: configs[0],
        status: statuses[0],
        jobs,
        logs,
        notifications,
      };
    },
    staleTime: 15000,
  });

  // Auto-suggest the cloned SuperAgent slug from the school identifier
  // using the convention school_messenger_<identifier_lowercased>.
  const schoolIdentifier = data?.school?.school_identifier;
  useEffect(() => {
    if (schoolIdentifier && !agentSlug) {
      setAgentSlug(`school_messenger_${schoolIdentifier.toLowerCase()}`);
    }
  }, [schoolIdentifier]);

  // Sync the gmail_connector_id from the config into the local input
  useEffect(() => {
    if (data?.config?.gmail_connector_id && !gmailConnectorId) {
      setGmailConnectorId(data.config.gmail_connector_id);
    }
  }, [data?.config?.gmail_connector_id]);

  // Sync the per-school HttpSMS credentials from the config into the local inputs
  useEffect(() => {
    if (data?.config?.httpsms_api_key && !httpsmsApiKey) {
      setHttpsmsApiKey(data.config.httpsms_api_key);
    }
    if (data?.config?.httpsms_from_number && !httpsmsFromNumber) {
      setHttpsmsFromNumber(data.config.httpsms_from_number);
    }
  }, [data?.config?.httpsms_api_key, data?.config?.httpsms_from_number]);

  const handleAIAction = async (action, extra = {}) => {
    setActing(action);
    try {
      const result = await callAI(action, { school_id: schoolId, ...extra });
      queryClient.invalidateQueries({ queryKey: ['ai-school-detail', schoolId] });
      if (action === 'activate_agent' && result?.warning) {
        toast.warning(result.warning);
      } else if (action === 'activate_agent' && result?.gmail_connected) {
        toast.success('Superagent activated — Gmail is connected and ready to send messages');
      } else {
        toast.success('Action completed');
      }
    } catch (err) {
      toast.error(err?.message || 'Action failed');
    } finally {
      setActing(null);
    }
  };

  const handleJobAction = async (jobId, action) => {
    setActing(jobId);
    try {
      await callAI(action, { job_id: jobId });
      queryClient.invalidateQueries({ queryKey: ['ai-school-detail', schoolId] });
      toast.success(action === 'retry_job' ? 'Job queued for retry' : 'Job cancelled');
    } catch (err) {
      toast.error(err?.message || 'Action failed');
    } finally {
      setActing(null);
    }
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-12">
        <RefreshCw className="w-6 h-6 text-muted-foreground animate-spin" />
      </div>
    );
  }

  const { school, config, status, jobs = [], logs = [], notifications = [] } = data || {};
  const pendingJobs = jobs.filter((j) => j.status === 'pending' || j.status === 'retrying');
  const failedJobs = jobs.filter((j) => j.status === 'failed');
  const completedJobs = jobs.filter((j) => j.status === 'completed');
  const pendingNotifications = notifications.filter((n) => n.status === 'pending' || n.status === 'retrying');

  return (
    <div className="space-y-5">
      <PageHeader
        title={school?.school_name || 'School'}
        subtitle={`${school?.school_identifier} · AI Detail`}
        actions={
          <Link to="/superadmin/ai">
            <Button variant="ghost" size="icon"><ArrowLeft className="w-4 h-4" /></Button>
          </Link>
        }
      />

      {/* Status card + quick actions */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-1">
          <AISchoolStatusCard school={school} config={config} status={status} onAction={(id, action, extra) => handleAIAction(action, extra)} acting={acting} />
        </div>

        {/* Config summary */}
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Bot className="w-4 h-4 text-primary" /> AI Configuration
            </CardTitle>
          </CardHeader>
          <CardContent>
            {!config ? (
              <div className="space-y-3">
                <p className="text-sm text-muted-foreground">AI not initialized for this school.</p>
                <Button size="sm" onClick={() => handleAIAction('init_school', {
                  school_identifier: school?.school_identifier,
                  school_name: school?.school_name,
                  plan: school?.plan,
                })} disabled={acting === 'init_school'}>
                  <Zap className="w-4 h-4" /> Initialize AI
                </Button>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-sm">
                  <div><p className="text-xs text-muted-foreground">Agent Name</p><p className="font-medium">{config.agent_name || 'Not set'}</p></div>
                  <div><p className="text-xs text-muted-foreground">Agent ID</p><p className="font-medium text-xs truncate">{config.agent_id || 'Not assigned'}</p></div>
                  <div>
                    <p className="text-xs text-muted-foreground">Gmail</p>
                    <p className={`font-medium text-xs truncate ${config.gmail_connected ? 'text-emerald-600' : 'text-amber-600'}`}>
                      {config.gmail_connected ? (config.gmail_address || 'Connected ✓') : 'Not connected'}
                    </p>
                  </div>
                  <div><p className="text-xs text-muted-foreground">Scan Interval</p><p className="font-medium">{config.scan_interval} min</p></div>
                  <div><p className="text-xs text-muted-foreground">Timezone</p><p className="font-medium">{config.timezone}</p></div>
                  <div><p className="text-xs text-muted-foreground">Sending Window</p><p className="font-medium">{config.allowed_sending_start_time} – {config.allowed_sending_end_time}</p></div>
                  <div><p className="text-xs text-muted-foreground">Retry Limit</p><p className="font-medium">{config.retry_limit}</p></div>
                  <div><p className="text-xs text-muted-foreground">Batch Size</p><p className="font-medium">{config.max_messages_per_batch}</p></div>
                </div>

                {/* Agent activation — link this school to its dedicated cloned agent */}
                <div className="pt-2 border-t border-border space-y-2">
                  <div className="flex items-center gap-2">
                    <Bot className="w-4 h-4 text-primary shrink-0" />
                    <p className="text-xs text-muted-foreground flex-1">
                      Link to this school's cloned SuperAgent. Default slug follows <code className="text-[10px] bg-muted px-1 rounded">school_messenger_{(school?.school_identifier || 'id').toLowerCase()}</code> — edit only if you named the clone differently.
                    </p>
                  </div>
                  {config.agent_enabled ? (
                    <div className="flex items-center gap-2">
                      <Badge variant="outline" className="text-emerald-600 border-emerald-300">
                        Active · {config.agent_name}
                      </Badge>
                      <Button size="sm" variant="outline" disabled={acting === 'deactivate_agent'}
                        onClick={() => handleAIAction('deactivate_agent')} className="h-7 text-xs text-red-600">
                        Deactivate
                      </Button>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2">
                      <Input
                        value={agentSlug}
                        onChange={(e) => setAgentSlug(e.target.value)}
                        placeholder="cloned agent slug"
                        className="h-8 text-xs flex-1"
                        disabled={!config.ai_enabled}
                      />
                      <Button size="sm" disabled={acting === 'activate_agent' || !config.ai_enabled || !agentSlug.trim()}
                        onClick={() => handleAIAction('activate_agent', { agent_name: agentSlug.trim(), gmail_connector_id: gmailConnectorId.trim() || null })} className="h-8 text-xs">
                        <Zap className="w-3 h-3" /> Activate
                      </Button>
                    </div>
                  )}
                </div>

                {/* Per-school Gmail connector — dedicated Gmail for this school */}
                <div className="pt-2 border-t border-border space-y-2">
                  <div className="flex items-center gap-2">
                    <Mail className="w-4 h-4 text-primary shrink-0" />
                    <p className="text-xs text-muted-foreground flex-1">
                      Dedicated Gmail connector for this school. Enter the workspace connector ID to route emails through this school's own Gmail account. Leave empty to use the shared "School Gmail" connector.
                    </p>
                  </div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <Badge variant="outline" className={config.gmail_connected ? 'text-emerald-600 border-emerald-300' : 'text-amber-600 border-amber-300'}>
                      {config.gmail_connected ? `Connected ✓ ${config.gmail_address ? '· ' + config.gmail_address : ''}` : 'Not connected'}
                    </Badge>
                    {config.gmail_connector_id ? (
                      <Badge variant="outline" className="text-xs text-muted-foreground">
                        <Link2 className="w-3 h-3 mr-1" /> {config.gmail_connector_id.slice(0, 12)}…
                      </Badge>
                    ) : (
                      <Badge variant="outline" className="text-xs text-muted-foreground">Shared connector</Badge>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <Input
                      value={gmailConnectorId}
                      onChange={(e) => setGmailConnectorId(e.target.value)}
                      placeholder="workspace Gmail connector ID (e.g. 6a7b…)"
                      className="h-8 text-xs flex-1"
                    />
                    <Button size="sm" variant="outline" disabled={acting === 'set_gmail_connector'}
                      onClick={async () => {
                        setActing('set_gmail_connector');
                        try {
                          const result = await callAI('set_gmail_connector', { school_id: schoolId, gmail_connector_id: gmailConnectorId.trim() || null });
                          queryClient.invalidateQueries({ queryKey: ['ai-school-detail', schoolId] });
                          if (result?.connected) {
                            toast.success(`Gmail connector linked — ${result.email || 'connected'}`);
                          } else {
                            toast.warning('Connector ID saved, but Gmail is not connected. Authorize it in Settings → OAuth Connectors.');
                          }
                        } catch (err) {
                          toast.error(err?.message || 'Failed to set connector');
                        } finally {
                          setActing(null);
                        }
                      }} className="h-8 text-xs">
                      <Link2 className="w-3 h-3" /> Link
                    </Button>
                  </div>
                  <p className="text-[10px] text-muted-foreground">
                    Register a new Gmail connector in Settings → OAuth Connectors, then paste its ID here. Each school can have its own dedicated Gmail for per-school email isolation.
                  </p>
                </div>

                {/* Per-school HttpSMS credentials — the school's own SMS gateway */}
                <div className="pt-2 border-t border-border space-y-2">
                  <div className="flex items-center gap-2">
                    <Smartphone className="w-4 h-4 text-primary shrink-0" />
                    <p className="text-xs text-muted-foreground flex-1">
                      Dedicated HttpSMS (httpsms.com) credentials for this school's SuperAgent. The agent reads these to send SMS through this school's own Android phone gateway — no platform-level SMS keys needed.
                    </p>
                  </div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <Badge variant="outline" className={config.httpsms_api_key ? 'text-emerald-600 border-emerald-300' : 'text-amber-600 border-amber-300'}>
                      {config.httpsms_api_key ? 'Configured ✓' : 'Not configured'}
                    </Badge>
                    {config.httpsms_from_number && (
                      <Badge variant="outline" className="text-xs text-muted-foreground">
                        <Smartphone className="w-3 h-3 mr-1" /> {config.httpsms_from_number}
                      </Badge>
                    )}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <Input
                      value={httpsmsApiKey}
                      onChange={(e) => setHttpsmsApiKey(e.target.value)}
                      placeholder="HttpSMS API key"
                      className="h-8 text-xs"
                    />
                    <Input
                      value={httpsmsFromNumber}
                      onChange={(e) => setHttpsmsFromNumber(e.target.value)}
                      placeholder="From number e.g. +2348012345678"
                      className="h-8 text-xs"
                    />
                  </div>
                  <Button size="sm" variant="outline" disabled={acting === 'set_httpsms'}
                    onClick={async () => {
                      setActing('set_httpsms');
                      try {
                        await callAI('update_config', {
                          school_id: schoolId,
                          config: {
                            httpsms_api_key: httpsmsApiKey.trim() || null,
                            httpsms_from_number: httpsmsFromNumber.trim() || null,
                          },
                        });
                        queryClient.invalidateQueries({ queryKey: ['ai-school-detail', schoolId] });
                        toast.success('HttpSMS credentials saved for this school');
                      } catch (err) {
                        toast.error(err?.message || 'Failed to save HttpSMS credentials');
                      } finally {
                        setActing(null);
                      }
                    }} className="h-8 text-xs">
                    <Smartphone className="w-3 h-3" /> Save HttpSMS
                  </Button>
                  <p className="text-[10px] text-muted-foreground">
                    Get these from the school's httpsms.com dashboard. The from-number is the Android phone SIM registered with HttpSMS.
                  </p>
                </div>

                <div className="flex flex-wrap gap-1.5 pt-2">
                  {[
                    ['Attendance', config.attendance_ai],
                    ['Finance', config.finance_ai],
                    ['Results', config.result_ai],
                    ['Library', config.library_ai],
                    ['Behaviour', config.behaviour_ai],
                    ['Inventory', config.inventory_ai],
                    ['Rewards', config.reward_ai],
                  ].map(([label, on]) => (
                    <Badge key={label} variant="outline" className={`text-xs ${on ? 'text-emerald-600 border-emerald-300' : 'text-muted-foreground'}`}>
                      {label} {on ? '✓' : '✗'}
                    </Badge>
                  ))}
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {[
                    ['Email', 'email_enabled'],
                    ['SMS', 'sms_enabled'],
                    ['WhatsApp', 'whatsapp_enabled'],
                  ].map(([label, key]) => {
                    const on = config[key];
                    return (
                      <button
                        key={label}
                        onClick={() => handleAIAction('update_config', { config: { [key]: !on } })}
                        disabled={acting === 'update_config'}
                        className={`text-xs px-2.5 py-1 rounded-full border font-medium transition-colors ${
                          on
                            ? 'text-emerald-600 border-emerald-300 bg-emerald-50 dark:bg-emerald-500/10'
                            : 'text-muted-foreground border-border hover:bg-muted'
                        }`}
                      >
                        {label} {on ? '✓' : '✗'}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Job Queue */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <CardTitle className="text-base">AI Job Queue</CardTitle>
            <div className="flex gap-2">
              <Button size="sm" variant="outline" onClick={() => handleAIAction('force_scan')} disabled={acting === 'force_scan' || !config?.ai_enabled}>
                <Zap className="w-4 h-4" /> Force Scan
              </Button>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <div className="flex gap-4 mb-3 text-sm">
            <span className="text-muted-foreground">{pendingJobs.length} pending</span>
            <span className="text-red-500">{failedJobs.length} failed</span>
            <span className="text-emerald-600">{completedJobs.length} completed</span>
          </div>
          <AIJobQueueTable
            jobs={jobs}
            onRetry={(jobId) => handleJobAction(jobId, 'retry_job')}
            onCancel={(jobId) => handleJobAction(jobId, 'cancel_job')}
            acting={acting}
          />
        </CardContent>
      </Card>

      {/* Notification Queue + Process */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <CardTitle className="text-base">Notification Queue</CardTitle>
            <Button size="sm" variant="outline" onClick={() => handleAIAction('process_notifications')} disabled={acting === 'process_notifications' || !config?.ai_enabled}>
              <Send className="w-4 h-4" /> Process Queue
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          {pendingNotifications.length === 0 ? (
            <p className="text-sm text-muted-foreground text-center py-4">No pending notifications.</p>
          ) : (
            <div className="space-y-2 max-h-[300px] overflow-y-auto">
              {notifications.map((n) => (
                <div key={n.id} className="flex items-center gap-3 p-2.5 rounded-lg bg-muted/30 text-sm">
                  <div className="shrink-0">
                    {n.channel === 'email' ? <Mail className="w-4 h-4 text-muted-foreground" /> : <Send className="w-4 h-4 text-muted-foreground" />}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="font-medium text-foreground text-xs truncate">{n.recipient_name || n.recipient}</p>
                    <p className="text-xs text-muted-foreground truncate">{n.subject || n.notification_type}</p>
                  </div>
                  <span className={`text-xs px-2 py-0.5 rounded-full shrink-0 ${
                    n.status === 'delivered' ? 'bg-emerald-100 text-emerald-700' :
                    n.status === 'failed' ? 'bg-red-100 text-red-700' :
                    n.status === 'sending' ? 'bg-amber-100 text-amber-700' :
                    'bg-slate-100 text-slate-600'
                  }`}>{n.status}</span>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* AI Logs */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Recent AI Activity</CardTitle>
        </CardHeader>
        <CardContent>
          <AILogViewer logs={logs} />
        </CardContent>
      </Card>
    </div>
  );
}