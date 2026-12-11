import React, { useState, useEffect } from 'react';
import { 
  X, 
  ShieldCheck, 
  Trash2, 
  RotateCcw, 
  MessageSquarePlus, 
  Send, 
  Eye, 
  CheckCircle2, 
  AlertTriangle, 
  LayoutDashboard, 
  Layers, 
  Inbox, 
  Users, 
  ExternalLink,
  Search,
  Filter,
  Check,
  Crown,
  Settings,
  ToggleLeft,
  ToggleRight,
  Clock,
  ThumbsUp,
  MessageSquare,
  ShieldAlert,
  Sparkles,
  UserCheck,
  UserX,
  Youtube,
  Instagram,
  Newspaper,
  Video,
  Maximize2,
  Minimize2,
  Home,
  ArrowLeft,
  Database,
  Download,
  Upload,
  HardDrive,
  Cloud,
  CloudUpload,
  RefreshCw,
  Zap,
  Copy,
  Bug,
  Terminal,
  Code,
  Edit3,
  UserCog,
  Globe,
  ChevronLeft,
  ChevronRight,
  FilePlus2,
  Award,
  Link2,
  Tag,
  Save,
  Plus,
  ArrowUp,
  ArrowDown,
  EyeOff,
  Key,
  Type,
  Rss,
  Compass
} from 'lucide-react';
import { 
  signInWithGoogleDrive, 
  getDriveAccessToken, 
  uploadBackupToGoogleDrive,
  initDriveAuthListener
} from '../../utils/googleDrive';
import { 
  ContentItem, 
  FeedbackItem, 
  UserProfile, 
  InboxMessage, 
  SiteAdminSettings,
  FailedDownloadReport,
  UnifiedApiProviderRow,
  UnifiedSocialCrawlSlot,
  createEmptyUnifiedProviderRow,
  normalizeUnifiedApiProviders,
  Platform,
  Category,
  SITE_CATEGORIES,
  getContentScore,
  getUserReputationStats
} from '../../types/content';
import { 
  resolveCoverImageUrl, 
  handleImageError, 
  getPlatformFallbackImage 
} from '../../utils/imageHelper';
import { api, getAdminHeaders, safeReadJsonResponse } from '../../services/api';
import { 
  getCDNConfig, 
  saveCDNConfig, 
  PHP_CDN_SCRIPT_CODE,
  generateComplexCdnToken,
  testCDNConnection,
  transferExternalUrlToCDN,
  CDNHealthReport,
  RemoteCDNQueueStatus
} from '../../services/cdnService';
import { InstagramPipelineDebugger } from './InstagramPipelineDebugger';
import { ImageCDNUpload } from '../common/ImageCDNUpload';
import { AdminTypographyTab } from './AdminTypographyTab';
import { AdminUserGroupsTab } from './AdminUserGroupsTab';

const LazyAutoFeedSection = React.lazy(() => import('./AutoFeedSection'));

interface AdminPanelModalProps {
  isOpen: boolean;
  onClose: () => void;
  user: UserProfile | null;
  contents: ContentItem[];
  onToggleSoftDelete: (contentId: string, shouldDelete: boolean) => void;
  onPermanentDelete: (contentId: string) => void;
  feedbackList: FeedbackItem[];
  onUpdateFeedbackStatus: (id: string, status: FeedbackItem['status'], reply?: string) => void;
  onSendAdminMessage: (msg: Omit<InboxMessage, 'id' | 'createdAt' | 'read'>) => void;
  siteSettings: SiteAdminSettings;
  onUpdateSiteSettings: (settings: SiteAdminSettings) => void;
  usersList: UserProfile[];
  onUpdateUserPermissions: (userId: string, updates: Partial<UserProfile>) => void;
  onApproveContent: (contentId: string) => void;
  onRejectContent: (contentId: string) => void;
  onUpdateContents?: (updatedContents: ContentItem[]) => void;
  onEditContent?: (contentId: string, updates: Partial<ContentItem>, customSuccessMsg?: string) => Promise<boolean> | boolean | void;
}

export const AdminPanelModal: React.FC<AdminPanelModalProps> = ({
  isOpen,
  onClose,
  user,
  contents = [],
  onToggleSoftDelete,
  onPermanentDelete,
  feedbackList = [],
  onUpdateFeedbackStatus,
  onSendAdminMessage,
  siteSettings,
  onUpdateSiteSettings,
  usersList = [],
  onUpdateUserPermissions,
  onApproveContent,
  onRejectContent,
  onUpdateContents,
  onEditContent
}) => {
  const [activeTab, setActiveTab] = useState<
    'dashboard' | 'contents' | 'batch_import' | 'users' | 'database' | 'diagnostic' | 'instagram_debug' | 'feedback' | 'broadcast' | 'settings' | 'typography' | 'rss' | 'composio'
  >('dashboard');
  const [rssCopiedKey, setRssCopiedKey] = useState<string | null>(null);
  const [rssSelectedFilter, setRssSelectedFilter] = useState<string>('all');

  // Composio Instagram Connection & Sync State
  const [composioApiKey, setComposioApiKey] = useState(() => siteSettings.composioApiKey || 'ck_o6j3ZmMqGcodzVON_NYQ');
  const [composioUsername, setComposioUsername] = useState(() => siteSettings.composioInstagramUsername || 'esmaeelgray');
  const [composioBotAccount, setComposioBotAccount] = useState(() => siteSettings.composioBotAccount || 'geekclub.ir__');
  const [composioSenderAccount, setComposioSenderAccount] = useState(() => siteSettings.composioSenderAccount || 'esmaeelgray');
  const [composioAutoSync, setComposioAutoSync] = useState(() => siteSettings.enableComposioAutoSync ?? true);
  const [isSavingComposio, setIsSavingComposio] = useState(false);
  const [composioSaveMsg, setComposioSaveMsg] = useState<{ success: boolean; text: string } | null>(null);
  const [isRunningComposioSync, setIsRunningComposioSync] = useState(false);
  const [isRunningDMSync, setIsRunningDMSync] = useState(false);
  const [composioSyncResult, setComposioSyncResult] = useState<{ success: boolean; message: string; count?: number } | null>(null);
  const [composioStatus, setComposioStatus] = useState<any>(null);
  const [isPhpCodeCopied, setIsPhpCodeCopied] = useState(false);

  const fetchComposioStatus = async () => {
    try {
      const status = await api.getComposioStatus();
      setComposioStatus(status);
    } catch {}
  };

  const handleSaveComposioSettings = async () => {
    setIsSavingComposio(true);
    setComposioSaveMsg(null);
    try {
      const res = await api.saveComposioConfig({
        apiKey: composioApiKey,
        username: composioUsername,
        botAccount: composioBotAccount,
        senderAccount: composioSenderAccount,
        autoSync: composioAutoSync
      });
      onUpdateSiteSettings({
        ...siteSettings,
        composioApiKey,
        composioInstagramUsername: composioUsername,
        composioBotAccount,
        composioSenderAccount,
        enableComposioAutoSync: composioAutoSync
      });
      setComposioSaveMsg({
        success: res.success !== false,
        text: res.message || 'تنظیمات اکانت‌های Composio با موفقیت ذخیره گردید.'
      });
      fetchComposioStatus();
    } catch (err: any) {
      setComposioSaveMsg({ success: false, text: err.message || 'خطا در ذخیره تنظیمات' });
    } finally {
      setIsSavingComposio(false);
    }
  };

  const handleRunComposioSyncNow = async () => {
    setIsRunningComposioSync(true);
    setComposioSyncResult(null);
    try {
      const res = await api.triggerComposioSync(composioUsername || 'esmaeelgray');
      setComposioSyncResult({
        success: res.success,
        message: res.message || (res.success ? 'همگام‌سازی با موفقیت انجام گردید.' : 'خطا در همگام‌سازی'),
        count: res.count
      });
      if (res.success) {
        fetchPanelContents();
        fetchComposioStatus();
      }
    } catch (err: any) {
      setComposioSyncResult({
        success: false,
        message: err.message || 'خطا در برقراری ارتباط با سرور'
      });
    } finally {
      setIsRunningComposioSync(false);
    }
  };

  const handleRunComposioDMSyncNow = async () => {
    setIsRunningDMSync(true);
    setComposioSyncResult(null);
    try {
      const res = await api.triggerComposioDMSync(composioBotAccount || 'geekclub.ir__', composioSenderAccount || 'esmaeelgray');
      setComposioSyncResult({
        success: res.success,
        message: res.message || (res.success ? 'استخراج پیام‌های دایرکت انجام شد.' : 'خطا در دریافت دایرکت'),
        count: res.count
      });
      if (res.success) {
        fetchPanelContents();
        fetchComposioStatus();
      }
    } catch (err: any) {
      setComposioSyncResult({
        success: false,
        message: err.message || 'خطا در برقراری ارتباط با سرور'
      });
    } finally {
      setIsRunningDMSync(false);
    }
  };

  const [composioDirectUrl, setComposioDirectUrl] = useState('');
  const [isPublishingDirect, setIsPublishingDirect] = useState(false);

  const handlePublishDirectUrl = async () => {
    if (!composioDirectUrl.trim()) return;
    setIsPublishingDirect(true);
    setComposioSyncResult(null);
    try {
      const res = await fetch('/api/composio/sync-dms', {
        method: 'POST',
        headers: await getAdminHeaders(),
        body: JSON.stringify({
          botAccount: composioBotAccount || 'geekclub.ir__',
          senderAccount: composioSenderAccount || 'esmaeelgray',
          directUrl: composioDirectUrl.trim()
        })
      });
      const data = await safeReadJsonResponse(res, 'خطا در انتشار لینک');
      setComposioSyncResult({
        success: data.success,
        message: data.message || (data.success ? 'محتوا با موفقیت در سایت منتشر شد.' : 'خطا در انتشار لینک'),
        count: data.count
      });
      if (data.success) {
        setComposioDirectUrl('');
        fetchPanelContents();
        fetchComposioStatus();
      }
    } catch (err: any) {
      setComposioSyncResult({ success: false, message: err.message || 'خطا در ارتباط با سرور' });
    } finally {
      setIsPublishingDirect(false);
    }
  };

  const [isRegisteringWebhook, setIsRegisteringWebhook] = useState(false);
  const [webhookRegisterMsg, setWebhookRegisterMsg] = useState<{ success: boolean; text: string } | null>(null);
  const [copiedWebhookUrl, setCopiedWebhookUrl] = useState(false);

  const handleRegisterComposioWebhook = async () => {
    setIsRegisteringWebhook(true);
    setWebhookRegisterMsg(null);
    try {
      const res = await api.registerComposioWebhook(composioApiKey, 'https://geekclub.ir/api/composio/webhook');
      setWebhookRegisterMsg({
        success: res.success,
        text: res.message || 'ثبت وب‌هوک با موفقیت انجام شد.'
      });
      fetchComposioStatus();
    } catch (err: any) {
      setWebhookRegisterMsg({ success: false, text: err.message || 'خطا در ثبت برنامه وب‌هوک Composio' });
    } finally {
      setIsRegisteringWebhook(false);
    }
  };

  const [isRunningComposioDebug, setIsRunningComposioDebug] = useState(false);
  const [composioDebugData, setComposioDebugData] = useState<any>(null);

  const handleRunComposioDebug = async () => {
    setIsRunningComposioDebug(true);
    try {
      const data = await api.testComposioDMDebug();
      setComposioDebugData(data);
    } catch (err: any) {
      setComposioDebugData({
        success: false,
        logs: [{ time: new Date().toLocaleTimeString('fa-IR'), level: 'error', message: err.message || 'خطا در ارتباط با سرور دیباگ' }]
      });
    } finally {
      setIsRunningComposioDebug(false);
    }
  };

  // Database Backup & Restore States
  const [isExportingDb, setIsExportingDb] = useState(false);
  const [isImportingDb, setIsImportingDb] = useState(false);
  const [importMessage, setImportMessage] = useState<{ success: boolean; text: string } | null>(null);
  const [isMergingSeeds, setIsMergingSeeds] = useState(false);
  const [mergeMessage, setMergeMessage] = useState<{ success: boolean; text: string } | null>(null);
  const [dbStats, setDbStats] = useState<any>(null);

  const fetchDbStats = async () => {
    try {
      const stats = await api.getDatabaseStats();
      if (stats && stats.data) {
        setDbStats(stats.data);
      }
    } catch {}
  };

  // Database Diagnostic States
  const [diagnosticReport, setDiagnosticReport] = useState<any>(null);
  const [isCheckingDiagnostic, setIsCheckingDiagnostic] = useState(false);

  const handleRunDiagnostic = async () => {
    setIsCheckingDiagnostic(true);
    try {
      const res = await api.checkDatabaseDiagnostic();
      setDiagnosticReport(res);
      fetchDbStats();
    } catch (err: any) {
      setDiagnosticReport({
        success: false,
        error: err.message || 'خطا در ارتباط با سرور',
        timestamp: new Date().toISOString()
      });
    } finally {
      setIsCheckingDiagnostic(false);
    }
  };

  // Apify Diagnostic States
  const [apifyDiagnosticReport, setApifyDiagnosticReport] = useState<any>(null);
  const [isCheckingApifyDiag, setIsCheckingApifyDiag] = useState(false);
  const [testInstagramUrl, setTestInstagramUrl] = useState('https://www.instagram.com/reel/C8_sample/');
  const [apifyTestRunResult, setApifyTestRunResult] = useState<any>(null);
  const [isRunningApifyTest, setIsRunningApifyTest] = useState(false);

  const handleRunApifyDiagnostic = async () => {
    setIsCheckingApifyDiag(true);
    try {
      const res = await api.checkApifyDiagnostic();
      setApifyDiagnosticReport(res);
    } catch (err: any) {
      setApifyDiagnosticReport({ success: false, message: err.message });
    } finally {
      setIsCheckingApifyDiag(false);
    }
  };

  const [isAbortingRuns, setIsAbortingRuns] = useState(false);
  const [abortResultMsg, setAbortResultMsg] = useState<string | null>(null);

  const handleAbortAllApifyRuns = async () => {
    setIsAbortingRuns(true);
    setAbortResultMsg(null);
    try {
      const res = await api.abortAllApifyRuns();
      setAbortResultMsg(res.message || 'عملیات آزادسازی صف پردازش‌ها با موفقیت انجام شد.');
      handleRunApifyDiagnostic();
    } catch (err: any) {
      setAbortResultMsg('خطا: ' + err.message);
    } finally {
      setIsAbortingRuns(false);
    }
  };

  const handleRunApifyLiveTest = async () => {
    setIsRunningApifyTest(true);
    setApifyTestRunResult(null);
    try {
      const res = await api.testApifyExtraction(testInstagramUrl);
      setApifyTestRunResult(res);
      handleRunApifyDiagnostic();
    } catch (err: any) {
      setApifyTestRunResult({ success: false, error: err.message, message: 'خطا در ارتباط با سرور تست' });
    } finally {
      setIsRunningApifyTest(false);
    }
  };

  // Automated System Diagnostics & Error Logs State
  const [fullDiagReport, setFullDiagReport] = useState<any>(null);
  const [systemLogsList, setSystemLogsList] = useState<any[]>([]);
  const [logFilterLevel, setLogFilterLevel] = useState<string>('all');
  const [logSearchTerm, setLogSearchTerm] = useState<string>('');
  const [isFixingTrash, setIsFixingTrash] = useState(false);
  const [fixTrashMsg, setFixTrashMsg] = useState<string | null>(null);

  const fetchLogs = async () => {
    try {
      const logs = await api.getSystemDiagnosticLogs({ level: logFilterLevel });
      setSystemLogsList(logs);
    } catch {}
  };

  const handleRunFullSystemCheck = async () => {
    setIsCheckingDiagnostic(true);
    try {
      const res = await api.runFullSystemCheck();
      setFullDiagReport(res.data || res);
      const dbRes = await api.checkDatabaseDiagnostic();
      setDiagnosticReport(dbRes);
      fetchDbStats();
      fetchLogs();
    } catch (err: any) {
      setFullDiagReport({
        status: 'error',
        healthScore: 0,
        errors: [err.message || 'خطا در برقراری ارتباط با سرور']
      });
    } finally {
      setIsCheckingDiagnostic(false);
    }
  };

  const handleFixTrashTombstones = async () => {
    setIsFixingTrash(true);
    setFixTrashMsg(null);
    try {
      const res = await api.fixTrashTombstones();
      setFixTrashMsg(res.message || 'اصلاح با موفقیت انجام شد.');
      handleRunFullSystemCheck();
    } catch (err: any) {
      setFixTrashMsg('خطا: ' + err.message);
    } finally {
      setIsFixingTrash(false);
    }
  };

  const handleClearLogs = async () => {
    await api.clearSystemDiagnosticLogs();
    setSystemLogsList([]);
  };

  // Failed Downloads Report & Retry State
  const [failedDownloads, setFailedDownloads] = useState<FailedDownloadReport[]>([]);
  const [failedDownloadsSummary, setFailedDownloadsSummary] = useState<{
    total: number;
    failedCount: number;
    resolvedCount: number;
  }>({ total: 0, failedCount: 0, resolvedCount: 0 });
  const [failedDownloadsFilter, setFailedDownloadsFilter] = useState<'all' | 'failed' | 'resolved' | 'instagram'>('all');
  const [isLoadingFailedDownloads, setIsLoadingFailedDownloads] = useState(false);
  const [retryingFailedIds, setRetryingFailedIds] = useState<Record<string, boolean>>({});
  const [isRetryingAllFailed, setIsRetryingAllFailed] = useState(false);
  const [failedRetryNotice, setFailedRetryNotice] = useState<{ success: boolean; text: string } | null>(null);
  const [copiedFailedUrlId, setCopiedFailedUrlId] = useState<string | null>(null);

  const fetchFailedDownloads = async (statusOverride?: 'all' | 'failed' | 'resolved') => {
    setIsLoadingFailedDownloads(true);
    try {
      const res = await api.getFailedDownloads(statusOverride || 'all');
      if (res.success) {
        setFailedDownloads(res.data || []);
        setFailedDownloadsSummary(res.summary || { total: 0, failedCount: 0, resolvedCount: 0 });
      }
    } catch {} finally {
      setIsLoadingFailedDownloads(false);
    }
  };

  const handleRetrySingleFailed = async (entry: FailedDownloadReport) => {
    setRetryingFailedIds((prev) => ({ ...prev, [entry.id]: true }));
    setFailedRetryNotice(null);
    try {
      const res = await api.retryFailedDownload(entry.id);
      if (res.item) {
        setFailedDownloads((prev) => prev.map((it) => (it.id === entry.id ? res.item! : it)));
      }
      await fetchFailedDownloads();
      if (res.resolved && res.contentUpdated) {
        fetchPanelContents();
      }
      setFailedRetryNotice({
        success: Boolean(res.resolved),
        text: res.resolved
          ? `لینک با موفقیت بازیابی و دانلود شد: ${entry.url}`
          : (res.message || 'تلاش مجدد ناموفق بود.')
      });
    } catch (err: any) {
      setFailedRetryNotice({
        success: false,
        text: err?.message || 'خطا در تلاش مجدد دانلود'
      });
    } finally {
      setRetryingFailedIds((prev) => ({ ...prev, [entry.id]: false }));
    }
  };

  const handleRetryAllFailed = async () => {
    setIsRetryingAllFailed(true);
    setFailedRetryNotice(null);
    try {
      const res = await api.retryAllFailedDownloads();
      if (Array.isArray(res.data)) {
        setFailedDownloads(res.data);
      }
      if (res.summary) {
        setFailedDownloadsSummary(res.summary);
      } else {
        await fetchFailedDownloads();
      }
      if ((res.succeededCount || 0) > 0) {
        fetchPanelContents();
      }
      setFailedRetryNotice({
        success: (res.succeededCount || 0) > 0 || (res.totalProcessed || 0) === 0,
        text: res.message || `تلاش مجدد دسته‌ای انجام شد (${res.succeededCount || 0} موفق، ${res.failedCount || 0} ناموفق).`
      });
    } catch (err: any) {
      setFailedRetryNotice({
        success: false,
        text: err?.message || 'خطا در اجرای تلاش مجدد دسته‌ای'
      });
    } finally {
      setIsRetryingAllFailed(false);
    }
  };

  const handleDeleteFailedEntry = async (id: string) => {
    const res = await api.deleteFailedDownload(id);
    if (res.success) {
      await fetchFailedDownloads();
    }
  };

  const handleClearFailedDownloads = async (scope: 'all' | 'resolved') => {
    const res = await api.clearFailedDownloads(scope);
    if (res.success) {
      setFailedRetryNotice({ success: true, text: res.message || 'پاکسازی با موفقیت انجام شد.' });
      await fetchFailedDownloads();
    }
  };

  const [panelContents, setPanelContents] = useState<ContentItem[]>(() => contents || []);
  const [isRefreshingContents, setIsRefreshingContents] = useState(false);

  useEffect(() => {
    if (Array.isArray(contents) && contents.length > 0) {
      setPanelContents(contents);
    }
  }, [contents]);

  const fetchPanelContents = async () => {
    setIsRefreshingContents(true);
    try {
      const res = await fetch(`/api/contents?includeDeleted=true&includeArchived=true&_t=${Date.now()}`);
      if (res.ok) {
        const json = await safeReadJsonResponse(res, 'خطا در دریافت لیست محتواها');
        if (Array.isArray(json.data)) {
          setPanelContents(json.data);
          onUpdateContents?.(json.data);
        }
      }
    } catch {} finally {
      setIsRefreshingContents(false);
    }
  };

  const handleRestoreItem = (id: string) => {
    onToggleSoftDelete(id, false);
    setPanelContents((prev) =>
      prev.map((c) => (c.id === id ? { ...c, isDeleted: false, isArchived: false, deletedAt: undefined } : c))
    );
  };

  const handlePermDeleteItem = (id: string) => {
    onPermanentDelete(id);
    setPanelContents((prev) => prev.filter((c) => c.id !== id));
  };

  useEffect(() => {
    if (isOpen) {
      fetchPanelContents();
      fetchFailedDownloads();
    }

    if (activeTab === 'contents') {
      fetchPanelContents();
    } else if (activeTab === 'settings') {
      syncApifyFromServer();
      fetchCdnQueueStatus();
    } else if (activeTab === 'diagnostic') {
      if (!diagnosticReport) handleRunDiagnostic();
      if (!apifyDiagnosticReport) handleRunApifyDiagnostic();
      if (!fullDiagReport) handleRunFullSystemCheck();
      fetchLogs();
      fetchFailedDownloads();
    } else if (activeTab === 'database') {
      if (!diagnosticReport) handleRunDiagnostic();
      fetchDbStats();
    } else if (activeTab === 'composio') {
      fetchComposioStatus();
    }
  }, [isOpen, activeTab, logFilterLevel]);

  // PostgreSQL Migration State
  const [isMigratingPostgres, setIsMigratingPostgres] = useState(false);
  const [postgresMigrationMessage, setPostgresMigrationMessage] = useState<{ success: boolean; text: string } | null>(null);

  const handleMigrateToPostgres = async () => {
    setIsMigratingPostgres(true);
    setPostgresMigrationMessage(null);
    try {
      const res = await api.migrateToPostgres();
      setPostgresMigrationMessage({
        success: res.success,
        text: res.message || (res.success ? 'اطلاعات با موفقیت به پایگاه داده PostgreSQL منتقل گردید.' : 'خطا در مهاجرت به PostgreSQL')
      });
      handleRunDiagnostic();
    } catch (err: any) {
      setPostgresMigrationMessage({
        success: false,
        text: err.message || 'خطا در برقراری ارتباط با سرور'
      });
    } finally {
      setIsMigratingPostgres(false);
    }
  };

  // Google Drive 12-Hour Automated Sync States
  const [driveUser, setDriveUser] = useState<{ email: string; displayName: string } | null>(null);
  const [driveToken, setDriveToken] = useState<string | null>(getDriveAccessToken());
  const [isConnectingDrive, setIsConnectingDrive] = useState(false);
  const [isUploadingDrive, setIsUploadingDrive] = useState(false);
  const [driveSyncMessage, setDriveSyncMessage] = useState<{ success: boolean; text: string; link?: string } | null>(null);
  const [lastDriveUploadTime, setLastDriveUploadTime] = useState<string | null>(null);

  useEffect(() => {
    const unsubscribe = initDriveAuthListener((user, token) => {
      setDriveUser({ email: user.email || '3dsaz1990@gmail.com', displayName: user.displayName || 'ادمین' });
      setDriveToken(token);
    });
    return () => unsubscribe();
  }, []);

  const handleConnectDrive = async () => {
    setIsConnectingDrive(true);
    setDriveSyncMessage(null);
    try {
      const { user, accessToken } = await signInWithGoogleDrive();
      setDriveUser({ email: user.email || '3dsaz1990@gmail.com', displayName: user.displayName || 'ادمین' });
      setDriveToken(accessToken);
      setDriveSyncMessage({
        success: true,
        text: `اکانت گوگل (${user.email || '3dsaz1990@gmail.com'}) با موفقیت متصل گردید.`
      });
    } catch (err: any) {
      setDriveSyncMessage({
        success: false,
        text: 'خطا در اتصال به گوگل درایو: ' + (err.message || 'ورود لغو شد.')
      });
    } finally {
      setIsConnectingDrive(false);
    }
  };

  const handleUploadDriveNow = async () => {
    const token = driveToken || getDriveAccessToken();
    if (!token) {
      setDriveSyncMessage({
        success: false,
        text: 'لطفاً ابتدا به اکانت گوگل درایو خود متصل شوید.'
      });
      return;
    }

    setIsUploadingDrive(true);
    setDriveSyncMessage(null);
    try {
      const dbData = await api.exportDatabase();
      const res = await uploadBackupToGoogleDrive(token, dbData);
      if (res.success) {
        const timeStr = new Date().toLocaleTimeString('fa-IR');
        setLastDriveUploadTime(timeStr);
        setDriveSyncMessage({
          success: true,
          text: `پشتیبان دیتابیس با موفقیت به گوگل درایو متصل شده ارسال شد (${res.fileName})`,
          link: res.webViewLink
        });
        try {
          const adminHeaders = await getAdminHeaders();
          await fetch('/api/database/backup-drive', {
            method: 'POST',
            headers: adminHeaders,
            body: JSON.stringify({ fileId: res.fileId, fileName: res.fileName })
          });
        } catch {}
      } else {
        setDriveSyncMessage({
          success: false,
          text: res.error || 'خطا در آپلود فایل به گوگل درایو'
        });
      }
    } catch (err: any) {
      setDriveSyncMessage({
        success: false,
        text: 'خطا در فرآیند ارسال به گوگل درایو: ' + err.message
      });
    } finally {
      setIsUploadingDrive(false);
    }
  };

  // 12-hour auto backup upload trigger if connected
  useEffect(() => {
    if (!driveToken) return;
    const interval = setInterval(() => {
      handleUploadDriveNow();
    }, 12 * 60 * 60 * 1000);
    return () => clearInterval(interval);
  }, [driveToken]);

  // Content moderation filter: 'all' | 'active' | 'pending' | 'trash'
  const [contentFilter, setContentFilter] = useState<'all' | 'active' | 'pending' | 'trash'>('all');
  const [contentSearch, setContentSearch] = useState('');

  // Admin Content Edit & Ownership Transfer Modal State
  const [adminEditingItem, setAdminEditingItem] = useState<ContentItem | null>(null);
  const [adminEditTitle, setAdminEditTitle] = useState('');
  const [adminEditDesc, setAdminEditDesc] = useState('');
  const [adminEditUrl, setAdminEditUrl] = useState('');
  const [adminEditCategory, setAdminEditCategory] = useState<Category>('tech');
  const [adminEditPlatform, setAdminEditPlatform] = useState<Platform>('article');
  const [adminEditThumbnail, setAdminEditThumbnail] = useState('');
  const [adminEditTags, setAdminEditTags] = useState('');
  const [adminEditDuration, setAdminEditDuration] = useState('');
  const [adminEditSourceName, setAdminEditSourceName] = useState('');
  const [adminEditSourceHandle, setAdminEditSourceHandle] = useState('');
  const [adminEditArticleContent, setAdminEditArticleContent] = useState('');
  const [adminEditOwnerUid, setAdminEditOwnerUid] = useState('');
  const [isSavingAdminEdit, setIsSavingAdminEdit] = useState(false);
  const [adminEditError, setAdminEditError] = useState<string | null>(null);

  // Admin Batch Source Importer State (10 items/page + Bulk Mixed URLs + Auto-Feed Reader)
  const [batchImportMode, setBatchImportMode] = useState<'source' | 'bulk_urls' | 'auto_feed'>('source');
  const [batchSourceUrl, setBatchSourceUrl] = useState('');
  const [batchSourceType, setBatchSourceType] = useState<'auto' | 'website' | 'instagram' | 'youtube' | 'aparat' | 'telegram'>('auto');
  const [bulkUrlsText, setBulkUrlsText] = useState('');
  const [bulkExtractProgress, setBulkExtractProgress] = useState<{ completed: number; total: number } | null>(null);
  const [batchPage, setBatchPage] = useState(1);
  const [batchItems, setBatchItems] = useState<any[]>([]);
  const [batchSelectedUrls, setBatchSelectedUrls] = useState<Set<string>>(new Set());
  const [batchMeta, setBatchMeta] = useState<{
    platform?: Platform;
    sourceName?: string;
    sourceHandle?: string;
    hasMore?: boolean;
    totalCount?: number | null;
  }>({});
  const [isFetchingBatch, setIsFetchingBatch] = useState(false);
  const [isImportingBatch, setIsImportingBatch] = useState(false);
  const [batchError, setBatchError] = useState<string | null>(null);
  const [batchSuccessMsg, setBatchSuccessMsg] = useState<string | null>(null);
  const [batchPreviouslyDeletedCount, setBatchPreviouslyDeletedCount] = useState<number>(0);
  const [batchOwnerUid, setBatchOwnerUid] = useState<string>('');
  const [batchCategoryOverride, setBatchCategoryOverride] = useState<Category | 'auto'>('auto');
  const [batchApprovalStatus, setBatchApprovalStatus] = useState<'approved' | 'pending'>('approved');
  const [expandedBatchCaptions, setExpandedBatchCaptions] = useState<Set<string>>(new Set());

  const [usersSubPage, setUsersSubPage] = useState<'list' | 'groups'>('list');

  const selectUsersSubPage = (subPage: 'list' | 'groups') => {
    setActiveTab('users');
    setUsersSubPage(subPage);
  };

  const selectBatchSubPage = (mode: 'source' | 'bulk_urls' | 'auto_feed') => {
    setActiveTab('batch_import');
    if (batchImportMode !== mode) {
      setBatchImportMode(mode);
      setBatchItems([]);
      setBatchSelectedUrls(new Set());
      setBatchError(null);
      setBatchSuccessMsg(null);
      setBatchPreviouslyDeletedCount(0);
    }
  };

  const openAdminEditModal = (item: ContentItem) => {
    setAdminEditingItem(item);
    setAdminEditTitle(item.title || '');
    setAdminEditDesc(item.description || '');
    setAdminEditUrl(item.url || '');
    setAdminEditCategory((item.category as Category) || 'tech');
    setAdminEditPlatform(item.platform || 'article');
    setAdminEditThumbnail(item.thumbnail || '');
    setAdminEditTags(Array.isArray(item.tags) ? item.tags.join('، ') : '');
    setAdminEditDuration(item.readingOrWatchTime || '');
    setAdminEditSourceName(item.sourceName || '');
    setAdminEditSourceHandle(item.sourceHandle || '');
    setAdminEditArticleContent(item.articleContent || '');
    // Match current owner uid in usersList
    const matchedOwner = usersList.find(
      (u) =>
        (item.authorUid && u.uid === item.authorUid) ||
        (item.sharedBy?.uid && u.uid === item.sharedBy.uid) ||
        (item.author?.name && u.displayName.trim().toLowerCase() === item.author.name.trim().toLowerCase())
    );
    setAdminEditOwnerUid(matchedOwner?.uid || item.authorUid || '');
    setAdminEditError(null);
  };

  const handleSaveAdminEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminEditingItem) return;
    if (!adminEditTitle.trim()) {
      setAdminEditError('عنوان محتوا نمی‌تواند خالی باشد.');
      return;
    }

    setIsSavingAdminEdit(true);
    setAdminEditError(null);
    try {
      const parsedTags = adminEditTags
        .split(/[,،]+/)
        .map((t) => t.trim().replace(/^#/, ''))
        .filter(Boolean);

      const selectedOwner = usersList.find((u) => u.uid === adminEditOwnerUid);
      const ownershipChanged = Boolean(
        selectedOwner &&
        selectedOwner.uid !== adminEditingItem.authorUid &&
        selectedOwner.uid !== adminEditingItem.sharedBy?.uid
      );

      const updates: Partial<ContentItem> = {
        title: adminEditTitle.trim(),
        hasCustomTitle: true,
        description: adminEditDesc.trim(),
        url: adminEditUrl.trim() || adminEditingItem.url,
        category: adminEditCategory,
        platform: adminEditPlatform,
        thumbnail: adminEditThumbnail.trim() || adminEditingItem.thumbnail,
        tags: parsedTags.length > 0 ? parsedTags : adminEditingItem.tags,
        readingOrWatchTime: adminEditDuration.trim() || adminEditingItem.readingOrWatchTime,
        sourceName: adminEditSourceName.trim() || undefined,
        sourceHandle: adminEditSourceHandle.trim() || undefined,
        ...(adminEditPlatform === 'article' ? { articleContent: adminEditArticleContent } : {}),
        ...(selectedOwner
          ? {
              authorUid: selectedOwner.uid,
              sharedBy: {
                uid: selectedOwner.uid,
                name: selectedOwner.displayName,
                username: selectedOwner.username,
                avatar: selectedOwner.photoURL
              },
              author: {
                ...adminEditingItem.author,
                name: selectedOwner.displayName,
                avatar: selectedOwner.photoURL,
                handle: selectedOwner.username
                  ? `@${selectedOwner.username.replace(/^@/, '')}`
                  : adminEditingItem.author.handle
              }
            }
          : {})
      };

      const msg = ownershipChanged
        ? `تغییرات ذخیره شد و مالکیت به ${selectedOwner?.displayName} منتقل گردید.`
        : 'جزییات محتوا توسط ادمین با موفقیت به‌روزرسانی شد.';

      let ok = true;
      if (onEditContent) {
        const res = await onEditContent(adminEditingItem.id, updates, msg);
        ok = res !== false;
      } else {
        const res = await api.updateContent(adminEditingItem.id, updates);
        ok = res.success;
      }

      if (!ok) {
        setAdminEditError('ذخیره تغییرات روی سرور با خطا مواجه شد.');
        return;
      }

      setPanelContents((prev) =>
        prev.map((c) => (c.id === adminEditingItem.id ? { ...c, ...updates } : c))
      );
      setAdminEditingItem(null);
    } catch (err: any) {
      setAdminEditError(err?.message || 'خطا در ذخیره تغییرات');
    } finally {
      setIsSavingAdminEdit(false);
    }
  };

  const handleFetchBatchPage = async (targetPage: number) => {
    const cleanInput = batchSourceUrl.trim();
    if (!cleanInput) {
      setBatchError('لطفاً آدرس وب‌سایت، صفحه اینستاگرام، کانال یوتیوب، آپارات یا تلگرام را وارد کنید.');
      return;
    }

    setIsFetchingBatch(true);
    setBatchError(null);
    setBatchSuccessMsg(null);
    try {
      const res = await api.fetchSourceFeed({
        url: cleanInput,
        sourceType: batchSourceType,
        page: targetPage
      });

      if (!res.success || !Array.isArray(res.items)) {
        setBatchError(res.message || 'خطا در استخراج لیست محتواهای منبع');
        if (targetPage === 1) {
          setBatchItems([]);
        }
        return;
      }

      setBatchPage(res.page || targetPage);
      setBatchItems(res.items);
      setBatchMeta({
        platform: res.platform,
        sourceName: res.sourceName,
        sourceHandle: res.sourceHandle,
        hasMore: Boolean(res.hasMore),
        totalCount: res.totalCount ?? null
      });
      const initialSelected = new Set<string>(
        res.items.filter((it: any) => !it.alreadyExists && it.url).map((it: any) => it.url)
      );
      setBatchSelectedUrls(initialSelected);
    } catch (err: any) {
      setBatchError(err?.message || 'خطا در ارتباط با سرور هنگام واکشی منبع');
    } finally {
      setIsFetchingBatch(false);
    }
  };

  const parseBulkUrlsInput = (rawText: string) => {
    const tokens = String(rawText || '')
      .split(/[\r\n\s]+/)
      .map((t) => t.trim().replace(/^[<("'`]+|[>),;"'`]+$/g, ''))
      .filter(Boolean);

    const uniqueUrls: string[] = [];
    const seen = new Set<string>();
    const platformCounts: Record<Platform, number> = {
      youtube: 0,
      instagram: 0,
      aparat: 0,
      telegram: 0,
      article: 0
    };
    let duplicateCount = 0;
    let invalidCount = 0;

    for (const token of tokens) {
      const candidate = /^https?:\/\//i.test(token)
        ? token
        : /^[a-z0-9-]+(?:\.[a-z0-9-]+)+(?:\/.*)?$/i.test(token)
          ? `https://${token}`
          : '';
      if (!candidate) {
        invalidCount++;
        continue;
      }
      try {
        const parsed = new URL(candidate);
        if (!['http:', 'https:'].includes(parsed.protocol) || !parsed.hostname.includes('.')) {
          invalidCount++;
          continue;
        }
        const normalized = parsed.toString();
        const dedupKey = normalized.replace(/\/$/, '').toLowerCase();
        if (seen.has(dedupKey)) {
          duplicateCount++;
          continue;
        }
        seen.add(dedupKey);
        uniqueUrls.push(normalized);

        const host = parsed.hostname.toLowerCase();
        if (host.includes('youtube.com') || host.includes('youtu.be')) platformCounts.youtube++;
        else if (host.includes('instagram.com') || host.includes('instagr.am')) platformCounts.instagram++;
        else if (host.includes('aparat.com')) platformCounts.aparat++;
        else if (host === 't.me' || host === 'telegram.me') platformCounts.telegram++;
        else platformCounts.article++;
      } catch {
        invalidCount++;
      }
    }

    return { uniqueUrls, duplicateCount, invalidCount, platformCounts };
  };

  const parsedBulkSummary = parseBulkUrlsInput(bulkUrlsText);

  const handleFetchBulkUrls = async () => {
    const { uniqueUrls } = parseBulkUrlsInput(bulkUrlsText);
    if (uniqueUrls.length === 0) {
      setBatchError('لطفاً حداقل یک لینک معتبر (از یوتیوب، اینستاگرام، آپارات، تلگرام یا وب‌سایت‌ها) وارد کنید.');
      return;
    }

    setIsFetchingBatch(true);
    setBatchError(null);
    setBatchSuccessMsg(null);
    setBatchPage(1);
    setBatchItems([]);
    setBatchSelectedUrls(new Set());
    setBulkExtractProgress({ completed: 0, total: uniqueUrls.length });
    setBatchMeta({
      platform: undefined,
      sourceName: 'لینک‌های گروهی (چندمنبعی)',
      sourceHandle: '',
      hasMore: false,
      totalCount: uniqueUrls.length
    });

    const CHUNK_SIZE = 4;
    const accumulatedItems: any[] = [];
    const accumulatedSelected = new Set<string>();

    try {
      for (let i = 0; i < uniqueUrls.length; i += CHUNK_SIZE) {
        const chunk = uniqueUrls.slice(i, i + CHUNK_SIZE);
        const res = await api.extractBulkUrls(chunk);
        if (!res.success || !Array.isArray(res.items)) {
          setBatchError(res.message || 'خطا در استخراج اطلاعات برخی لینک‌ها');
          break;
        }

        for (const it of res.items) {
          accumulatedItems.push(it);
          if (!it.alreadyExists && !it.extractFailed && it.url) {
            accumulatedSelected.add(it.url);
          }
        }

        setBatchItems([...accumulatedItems]);
        setBatchSelectedUrls(new Set(accumulatedSelected));
        setBulkExtractProgress({
          completed: Math.min(uniqueUrls.length, i + chunk.length),
          total: uniqueUrls.length
        });
      }

      if (accumulatedItems.length > 0) {
        const readyCount = accumulatedItems.filter((it) => !it.alreadyExists && !it.extractFailed).length;
        const existsCount = accumulatedItems.filter((it) => it.alreadyExists).length;
        const failCount = accumulatedItems.filter((it) => it.extractFailed).length;
        setBatchSuccessMsg(
          `بررسی ${accumulatedItems.length} لینک انجام شد: ${readyCount} مورد آماده افزودن` +
            (existsCount > 0 ? ` • ${existsCount} مورد قبلاً ثبت شده` : '') +
            (failCount > 0 ? ` • ${failCount} مورد ناموفق` : '')
        );
      }
    } catch (err: any) {
      setBatchError(err?.message || 'خطا در ارتباط با سرور هنگام استخراج لینک‌ها');
    } finally {
      setIsFetchingBatch(false);
      setBulkExtractProgress(null);
    }
  };

  const handleToggleBatchItem = (url: string) => {
    setBatchSelectedUrls((prev) => {
      const next = new Set(prev);
      if (next.has(url)) next.delete(url);
      else next.add(url);
      return next;
    });
  };

  const handleSelectAllNewBatch = (selectAll: boolean) => {
    if (!selectAll) {
      setBatchSelectedUrls(new Set());
      return;
    }
    const next = new Set<string>(
      batchItems.filter((it) => !it.alreadyExists && !it.extractFailed && it.url).map((it) => it.url)
    );
    setBatchSelectedUrls(next);
  };

  const handleRunBatchImport = async () => {
    const selectedItems = batchItems.filter((it) => batchSelectedUrls.has(it.url));
    if (selectedItems.length === 0) {
      setBatchError('حداقل یک مورد جدید برای افزودن به سایت انتخاب کنید.');
      return;
    }

    setIsImportingBatch(true);
    setBatchError(null);
    setBatchSuccessMsg(null);
    setBatchPreviouslyDeletedCount(0);
    try {
      const res = await api.batchImportContents({
        items: selectedItems,
        ownerUid: batchOwnerUid || undefined,
        categoryOverride: batchCategoryOverride,
        approvalStatus: batchApprovalStatus
      });

      if (!res.success) {
        setBatchError(res.message || 'خطا در افزودن دسته‌ای محتواها');
        return;
      }

      const addedItems = Array.isArray(res.data) ? res.data : [];
      if (addedItems.length > 0) {
        setPanelContents((prev) => {
          const existingIds = new Set(prev.map((p) => p.id));
          const merged = [...addedItems.filter((a) => !existingIds.has(a.id)), ...prev];
          onUpdateContents?.(merged);
          return merged;
        });
      }

      const importedUrlSet = new Set(selectedItems.map((it) => it.url));
      setBatchItems((prev) =>
        prev.map((it) => (importedUrlSet.has(it.url) ? { ...it, alreadyExists: true } : it))
      );
      setBatchSelectedUrls(new Set());
      setBatchPreviouslyDeletedCount(Number(res.previouslyDeletedCount || 0));
      setBatchSuccessMsg(
        res.message ||
          `تعداد ${res.addedCount ?? addedItems.length} محتوا با موفقیت به سایت اضافه شد.`
      );
    } catch (err: any) {
      setBatchError(err?.message || 'خطا در ارتباط با سرور هنگام درون‌ریزی');
    } finally {
      setIsImportingBatch(false);
    }
  };

  // Users filter & search
  const [userSearch, setUserSearch] = useState('');
  const [userFilter, setUserFilter] = useState<'all' | 'auto_approved' | 'need_approval' | 'admins'>('all');

  // Feedback filter
  const [feedbackStatusFilter, setFeedbackStatusFilter] = useState<string>('all');

  // Broadcast message form
  const [msgSubject, setMsgSubject] = useState('');
  const [msgContent, setMsgContent] = useState('');
  const [broadcastSent, setBroadcastSent] = useState(false);

  // CDN Configuration state
  const [cdnEndpoint, setCdnEndpoint] = useState(() => getCDNConfig().endpointUrl);
  const [cdnToken, setCdnToken] = useState(() => getCDNConfig().apiToken);
  const [copiedPhpScript, setCopiedPhpScript] = useState(false);
  const [cdnSaveSuccess, setCdnSaveSuccess] = useState(false);
  const [forumToken, setForumToken] = useState('');
  const [copiedTokenKey, setCopiedTokenKey] = useState<'geekclub' | 'forum' | null>(null);

  const escapePhpSingleQuote = (val: string) => val.replace(/\\/g, '\\\\').replace(/'/g, "\\'");

  const renderedPhpCdnScript = PHP_CDN_SCRIPT_CODE
    .replace(
      'CHANGE_ME_GEEKCLUB_LONG_RANDOM_SECRET',
      cdnToken.trim() ? escapePhpSingleQuote(cdnToken.trim()) : 'CHANGE_ME_GEEKCLUB_LONG_RANDOM_SECRET'
    )
    .replace(
      'CHANGE_ME_FORUM_LONG_RANDOM_SECRET',
      forumToken.trim() ? escapePhpSingleQuote(forumToken.trim()) : 'CHANGE_ME_FORUM_LONG_RANDOM_SECRET'
    );

  const handleGenerateComplexTokens = () => {
    const newGeekToken = generateComplexCdnToken(64);
    const newForumToken = generateComplexCdnToken(64);
    setCdnToken(newGeekToken);
    setForumToken(newForumToken);
  };

  const handleCopySiteToken = (key: 'geekclub' | 'forum', value: string) => {
    if (!value.trim()) return;
    navigator.clipboard.writeText(value.trim());
    setCopiedTokenKey(key);
    setTimeout(() => setCopiedTokenKey(null), 2000);
  };

  const handleCopyPhpCode = () => {
    navigator.clipboard.writeText(renderedPhpCdnScript);
    setIsPhpCodeCopied(true);
    setTimeout(() => setIsPhpCodeCopied(false), 2500);
  };

  // CDN Health Check & Diagnostics state
  const [cdnHealthReport, setCdnHealthReport] = useState<CDNHealthReport | null>(null);
  const [isTestingCdn, setIsTestingCdn] = useState(false);

  // CDN Queue & Concurrency Monitor state
  const [cdnQueueData, setCdnQueueData] = useState<{
    endpoint: string;
    hasToken: boolean;
    local: {
      maxConcurrent: number;
      activeCount: number;
      waitingCount: number;
      totalCompleted: number;
      totalRetried: number;
      totalFailed: number;
      activeItems: Array<{ id: string; kind: 'image' | 'video'; filename: string; folder: string; startedAt: string }>;
      recentTransfers: Array<{
        id: string;
        kind: 'image' | 'video';
        filename: string;
        folder: string;
        status: 'success' | 'retried' | 'failed';
        durationMs: number;
        waitedMs: number;
        attempts: number;
        url?: string;
        error?: string;
        finishedAt: string;
      }>;
    };
    remote: RemoteCDNQueueStatus;
  } | null>(null);
  const [isLoadingCdnQueue, setIsLoadingCdnQueue] = useState(false);
  const [cdnQueueError, setCdnQueueError] = useState<string | null>(null);
  const [cdnAutoRefresh, setCdnAutoRefresh] = useState(false);

  const fetchCdnQueueStatus = async (silent = false) => {
    if (!silent) setIsLoadingCdnQueue(true);
    setCdnQueueError(null);
    try {
      const res = await fetch(`/api/admin/cdn-queue-status?_t=${Date.now()}`, {
        headers: await getAdminHeaders()
      });
      if (!res.ok) {
        setCdnQueueError(`خطا در دریافت وضعیت صف (${res.status})`);
        return;
      }
      const json = await safeReadJsonResponse(res, 'خطا در خواندن وضعیت صف CDN');
      if (json?.success && json?.data) {
        setCdnQueueData(json.data);
      } else {
        setCdnQueueError(json?.message || 'پاسخ نامعتبر از سرور');
      }
    } catch (err: any) {
      setCdnQueueError(err?.message || 'خطا در ارتباط با سرور');
    } finally {
      if (!silent) setIsLoadingCdnQueue(false);
    }
  };

  useEffect(() => {
    if (!isOpen || activeTab !== 'settings' || !cdnAutoRefresh) return;
    const timer = setInterval(() => {
      fetchCdnQueueStatus(true);
    }, 4000);
    return () => clearInterval(timer);
  }, [isOpen, activeTab, cdnAutoRefresh]);

  // CDN Image Migration state
  const [isMigratingImages, setIsMigratingImages] = useState(false);
  const [migrationStatus, setMigrationStatus] = useState<{
    current: number;
    total: number;
    currentTitle: string;
    completed: boolean;
  } | null>(null);
  const [migrationLogs, setMigrationLogs] = useState<string[]>([]);

  const handleTestCDNHealth = async () => {
    setIsTestingCdn(true);
    try {
      const report = await testCDNConnection();
      setCdnHealthReport(report);
    } catch {
      setCdnHealthReport({
        ok: false,
        statusCode: 0,
        endpoint: cdnEndpoint,
        latencyMs: 0,
        message: 'خطا در ارزیابی سرور CDN',
        details: 'امکان برقراری ارتباط وجود ندارد.',
        timestamp: new Date().toLocaleTimeString('fa-IR')
      });
    } finally {
      setIsTestingCdn(false);
    }
  };

  // Unified API Provider Pool State (4 rows per entry: name, apify api 1, apify api 2, socialcrawl.dev)
  const [unifiedProviders, setUnifiedProviders] = useState<UnifiedApiProviderRow[]>(() =>
    normalizeUnifiedApiProviders(siteSettings)
  );
  const [apifyActor, setApifyActor] = useState(() => siteSettings.apifyActorId || 'apify~instagram-scraper');
  const [enableAltApi, setEnableAltApi] = useState<boolean>(() => {
    if (typeof siteSettings.enableAgeRestrictedAltApi === 'boolean') {
      return siteSettings.enableAgeRestrictedAltApi;
    }
    return normalizeUnifiedApiProviders(siteSettings).some((r) => Boolean(r.socialcrawl.apiKey));
  });
  const [altEndpointUrl, setAltEndpointUrl] = useState(
    () => siteSettings.ageRestrictedAltEndpointUrl || 'https://www.socialcrawl.dev'
  );
  const [altTestUrl, setAltTestUrl] = useState('https://www.instagram.com/p/DfsMaVAOH2x/');
  const [revealedFields, setRevealedFields] = useState<Record<string, boolean>>({});
  const [copiedFieldKey, setCopiedFieldKey] = useState<string | null>(null);
  const [testingScope, setTestingScope] = useState<string | null>(null);
  const [isSavingProviders, setIsSavingProviders] = useState(false);
  const [providerTestResult, setProviderTestResult] = useState<{
    ok: boolean;
    message: string;
    details?: string;
  } | null>(null);
  const [slotTestFeedback, setSlotTestFeedback] = useState<Record<string, { ok: boolean; text: string }>>({});
  const [providerSaveSuccess, setProviderSaveSuccess] = useState(false);

  const syncApifyFromServer = async () => {
    try {
      const res = await fetch(`/api/site-settings?_t=${Date.now()}`, {
        headers: await getAdminHeaders()
      });
      if (!res.ok) return;
      const json = await safeReadJsonResponse(res, 'خطا در دریافت تنظیمات سایت');
      const remote = json?.data as SiteAdminSettings | undefined;
      if (remote) {
        const normalizedRows = normalizeUnifiedApiProviders(remote);
        setUnifiedProviders(normalizedRows);
        if (remote.apifyActorId) setApifyActor(remote.apifyActorId);
        if (typeof remote.enableAgeRestrictedAltApi === 'boolean') {
          setEnableAltApi(remote.enableAgeRestrictedAltApi);
        } else if (normalizedRows.some((r) => Boolean(r.socialcrawl.apiKey))) {
          setEnableAltApi(true);
        }
        if (typeof remote.ageRestrictedAltEndpointUrl === 'string' && remote.ageRestrictedAltEndpointUrl.trim()) {
          setAltEndpointUrl(remote.ageRestrictedAltEndpointUrl.trim());
        }
        if (typeof remote.cdnEndpoint === 'string' && remote.cdnEndpoint.trim()) {
          setCdnEndpoint(remote.cdnEndpoint.trim());
          saveCDNConfig({ endpointUrl: remote.cdnEndpoint.trim() });
        }
        if (typeof remote.cdnSecret === 'string' && remote.cdnSecret.trim()) {
          setCdnToken(remote.cdnSecret.trim());
          saveCDNConfig({ apiToken: remote.cdnSecret.trim() });
        }
        onUpdateSiteSettings({
          ...siteSettings,
          ...remote,
          unifiedApiProviders: normalizedRows
        });
      }
    } catch {}
  };

  const persistUnifiedProviders = async (
    rows: UnifiedApiProviderRow[],
    options?: { showSavedBanner?: boolean; overrideEnableAltApi?: boolean }
  ) => {
    setIsSavingProviders(true);
    const cleanedRows: UnifiedApiProviderRow[] = rows.map((row, idx) => ({
      id: String(row.id || `provider-${Date.now()}-${idx + 1}`),
      name: (row.name || '').trim() || `اکانت ${idx + 1}`,
      enabled: row.enabled !== false,
      apifyApi1: {
        ...row.apifyApi1,
        token: (row.apifyApi1?.token || '').trim(),
        status: row.apifyApi1?.status || 'unknown'
      },
      apifyApi2: {
        ...row.apifyApi2,
        token: (row.apifyApi2?.token || '').trim(),
        status: row.apifyApi2?.status || 'unknown'
      },
      socialcrawl: {
        ...row.socialcrawl,
        apiKey: (row.socialcrawl?.apiKey || '').trim(),
        status: row.socialcrawl?.status || 'unknown'
      },
      socialcrawl2: {
        ...row.socialcrawl2,
        apiKey: (row.socialcrawl2?.apiKey || '').trim(),
        status: row.socialcrawl2?.status || 'unknown'
      }
    }));

    const cleanActor = (apifyActor || 'apify~instagram-scraper').trim() || 'apify~instagram-scraper';
    const cleanEndpoint = (altEndpointUrl || 'https://www.socialcrawl.dev').trim() || 'https://www.socialcrawl.dev';
    const hasAnySocialCrawl = cleanedRows.some(
      (r) => r.enabled !== false && Boolean(r.socialcrawl.apiKey || r.socialcrawl2?.apiKey)
    );
    const hadSocialCrawlBefore = unifiedProviders.some(
      (r) => Boolean(r.socialcrawl.apiKey || r.socialcrawl2?.apiKey)
    );

    const nextEnableAltApi =
      typeof options?.overrideEnableAltApi === 'boolean'
        ? options.overrideEnableAltApi
        : (!hadSocialCrawlBefore && hasAnySocialCrawl && !enableAltApi ? true : enableAltApi);

    setUnifiedProviders(cleanedRows);
    setApifyActor(cleanActor);
    setAltEndpointUrl(cleanEndpoint);
    setEnableAltApi(nextEnableAltApi);

    const payload: Partial<SiteAdminSettings> = {
      unifiedApiProviders: cleanedRows,
      apifyActorId: cleanActor,
      enableAgeRestrictedAltApi: nextEnableAltApi,
      ageRestrictedAltApiProvider: 'socialcrawl',
      ageRestrictedAltEndpointUrl: cleanEndpoint,
      ageRestrictedAltApiHeaderName: 'x-api-key'
    };

    try {
      const res = await fetch('/api/site-settings', {
        method: 'POST',
        headers: await getAdminHeaders(),
        body: JSON.stringify(payload)
      });
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        setProviderTestResult({
          ok: false,
          message: errBody.error || `خطا در ذخیره تنظیمات روی سرور (کد ${res.status})`,
          details: 'لطفاً با کلید ادمین معتبر وارد شوید و مجدداً ذخیره کنید.'
        });
        return false;
      }
      const savedJson = await res.json().catch(() => null);
      const serverData = (savedJson?.data || {}) as Partial<SiteAdminSettings>;
      onUpdateSiteSettings({
        ...siteSettings,
        ...payload,
        ...serverData,
        unifiedApiProviders: cleanedRows
      });

      if (options?.showSavedBanner !== false) {
        setProviderSaveSuccess(true);
        setTimeout(() => setProviderSaveSuccess(false), 2600);
      }
      return true;
    } catch (err: any) {
      setProviderTestResult({
        ok: false,
        message: 'خطا در ارتباط با سرور هنگام ذخیره تنظیمات APIها',
        details: err?.message
      });
      return false;
    } finally {
      setIsSavingProviders(false);
    }
  };

  const handleAddUnifiedProviderRow = () => {
    setUnifiedProviders((prev) => [...prev, createEmptyUnifiedProviderRow(prev.length + 1)]);
  };

  const handleRemoveUnifiedProviderRow = async (id: string) => {
    const nextRows = unifiedProviders.filter((r) => r.id !== id);
    await persistUnifiedProviders(nextRows, { showSavedBanner: false });
  };

  const handleMoveUnifiedProviderRow = async (idx: number, direction: -1 | 1) => {
    const targetIdx = idx + direction;
    if (targetIdx < 0 || targetIdx >= unifiedProviders.length) return;
    const copy = [...unifiedProviders];
    const [moved] = copy.splice(idx, 1);
    copy.splice(targetIdx, 0, moved);
    await persistUnifiedProviders(copy, { showSavedBanner: false });
  };

  const handleToggleUnifiedProviderEnabled = async (id: string) => {
    const nextRows = unifiedProviders.map((r) =>
      r.id === id ? { ...r, enabled: r.enabled === false } : r
    );
    await persistUnifiedProviders(nextRows, { showSavedBanner: false });
  };

  const handleUpdateProviderRowName = (id: string, name: string) => {
    setUnifiedProviders((prev) => prev.map((r) => (r.id === id ? { ...r, name } : r)));
  };

  const handleUpdateApifySlot = (
    id: string,
    slotKey: 'apifyApi1' | 'apifyApi2',
    tokenValue: string
  ) => {
    const scopeSuffix = slotKey === 'apifyApi1' ? 'apify1' : 'apify2';
    setSlotTestFeedback((prev) => {
      const copy = { ...prev };
      delete copy[`${id}::${scopeSuffix}`];
      return copy;
    });
    setUnifiedProviders((prev) =>
      prev.map((r) =>
        r.id === id
          ? {
              ...r,
              [slotKey]: {
                ...r[slotKey],
                token: tokenValue,
                status: 'unknown',
                lastError: undefined
              }
            }
          : r
      )
    );
  };

  const handleUpdateSocialCrawlSlot = (
    id: string,
    slotKey: 'socialcrawl' | 'socialcrawl2',
    apiKeyValue: string
  ) => {
    const scopeSuffix = slotKey === 'socialcrawl' ? 'sc' : 'sc2';
    setSlotTestFeedback((prev) => {
      const copy = { ...prev };
      delete copy[`${id}::${scopeSuffix}`];
      return copy;
    });
    setUnifiedProviders((prev) =>
      prev.map((r) =>
        r.id === id
          ? {
              ...r,
              [slotKey]: {
                ...(r[slotKey] || { apiKey: '', status: 'unknown' }),
                apiKey: apiKeyValue,
                status: 'unknown',
                lastError: undefined
              }
            }
          : r
      )
    );
  };

  const handleCopyProviderKey = (fieldKey: string, value: string) => {
    if (!value) return;
    navigator.clipboard.writeText(value);
    setCopiedFieldKey(fieldKey);
    setTimeout(() => setCopiedFieldKey((curr) => (curr === fieldKey ? null : curr)), 1800);
  };

  const toggleRevealField = (fieldKey: string) => {
    setRevealedFields((prev) => ({ ...prev, [fieldKey]: !prev[fieldKey] }));
  };

  const handleTestSingleUnifiedSlot = async (
    row: UnifiedApiProviderRow,
    slot: 'apifyApi1' | 'apifyApi2' | 'socialcrawl' | 'socialcrawl2'
  ) => {
    const scopeSuffix =
      slot === 'apifyApi1'
        ? 'apify1'
        : slot === 'apifyApi2'
        ? 'apify2'
        : slot === 'socialcrawl2'
        ? 'sc2'
        : 'sc';
    const scopeKey = `${row.id}::${scopeSuffix}`;
    const rawKey =
      slot === 'socialcrawl' || slot === 'socialcrawl2'
        ? (row[slot]?.apiKey || '').trim()
        : (row[slot]?.token || '').trim();

    if (!rawKey) {
      setSlotTestFeedback((prev) => ({
        ...prev,
        [scopeKey]: { ok: false, text: 'ابتدا کلید را وارد کنید.' }
      }));
      return;
    }

    setTestingScope(scopeKey);
    try {
      const cleanActor = (apifyActor || 'apify~instagram-scraper').trim() || 'apify~instagram-scraper';
      const cleanEndpoint = (altEndpointUrl || 'https://www.socialcrawl.dev').trim() || 'https://www.socialcrawl.dev';
      const headers = await getAdminHeaders();

      if (slot === 'socialcrawl' || slot === 'socialcrawl2') {
        const res = await fetch('/api/test-alt-api', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            provider: 'socialcrawl',
            endpointUrl: cleanEndpoint,
            apiKey: rawKey,
            apiHeaderName: 'x-api-key',
            testUrl: altTestUrl.trim() || undefined
          })
        });
        const data = await safeReadJsonResponse(res, 'خطا در تست SocialCrawl');
        const ok = Boolean(res.ok && data.success);
        const nextStatus: 'active' | 'exhausted' | 'invalid' =
          ok ? 'active' : (data.data?.status === 'exhausted' ? 'exhausted' : 'invalid');

        const nextRows = unifiedProviders.map((item) =>
          item.id === row.id
            ? {
                ...item,
                [slot]: {
                  ...(item[slot] || { apiKey: rawKey }),
                  status: nextStatus,
                  remainingCredits:
                    typeof data.data?.remainingCredits === 'number'
                      ? data.data.remainingCredits
                      : item[slot]?.remainingCredits,
                  lastError: ok ? undefined : data.message
                }
              }
            : item
        );
        await persistUnifiedProviders(nextRows, { showSavedBanner: false });

        const balText =
          typeof data.data?.remainingCredits === 'number'
            ? ` (${data.data.remainingCredits} کردیت)`
            : '';
        setSlotTestFeedback((prev) => ({
          ...prev,
          [scopeKey]: {
            ok,
            text: ok
              ? `${data.message || 'اتصال تایید شد'}${balText}`
              : (data.message || 'تست SocialCrawl ناموفق بود')
          }
        }));
      } else {
        const res = await fetch('/api/test-apify', {
          method: 'POST',
          headers,
          body: JSON.stringify({ token: rawKey, actorId: cleanActor })
        });
        const data = await safeReadJsonResponse(res, 'خطا در تست Apify');
        const ok = Boolean(res.ok && data.success);
        const nextStatus: 'active' | 'exhausted' | 'invalid' =
          ok ? 'active' : (data.data?.status === 'exhausted' ? 'exhausted' : 'invalid');

        const nextRows = unifiedProviders.map((item) =>
          item.id === row.id
            ? {
                ...item,
                [slot]: {
                  ...item[slot],
                  status: nextStatus,
                  username: data.data?.username || item[slot].username,
                  remainingCreditUsd:
                    typeof data.data?.remainingCreditUsd === 'number'
                      ? data.data.remainingCreditUsd
                      : item[slot].remainingCreditUsd,
                  monthlyUsageUsd:
                    typeof data.data?.monthlyUsageUsd === 'number'
                      ? data.data.monthlyUsageUsd
                      : item[slot].monthlyUsageUsd,
                  maxMonthlyUsageUsd:
                    typeof data.data?.maxMonthlyUsageUsd === 'number'
                      ? data.data.maxMonthlyUsageUsd
                      : item[slot].maxMonthlyUsageUsd,
                  lastError: ok ? undefined : data.message
                }
              }
            : item
        );
        await persistUnifiedProviders(nextRows, { showSavedBanner: false });

        const creditText =
          typeof data.data?.remainingCreditUsd === 'number'
            ? ` ($${data.data.remainingCreditUsd.toFixed(2)})`
            : '';
        setSlotTestFeedback((prev) => ({
          ...prev,
          [scopeKey]: {
            ok,
            text: ok
              ? `${data.message || 'توکن فعال است'}${creditText}`
              : (data.message || 'خطا در اتصال به Apify')
          }
        }));
      }
    } catch (err: any) {
      setSlotTestFeedback((prev) => ({
        ...prev,
        [scopeKey]: { ok: false, text: err?.message || 'خطا در ارتباط با سرور تست' }
      }));
    } finally {
      setTestingScope(null);
    }
  };

  const handleTestSingleUnifiedRow = async (row: UnifiedApiProviderRow) => {
    const t1 = (row.apifyApi1?.token || '').trim();
    const t2 = (row.apifyApi2?.token || '').trim();
    const scKey = (row.socialcrawl?.apiKey || '').trim();
    const scKey2 = (row.socialcrawl2?.apiKey || '').trim();

    if (!t1 && !t2 && !scKey && !scKey2) {
      setProviderTestResult({
        ok: false,
        message: `[${row.name || 'ردیف'}] هیچ کلید API در این سطر وارد نشده است.`
      });
      return;
    }

    setTestingScope(row.id);
    setProviderTestResult(null);

    try {
      const cleanActor = (apifyActor || 'apify~instagram-scraper').trim() || 'apify~instagram-scraper';
      const cleanEndpoint = (altEndpointUrl || 'https://www.socialcrawl.dev').trim() || 'https://www.socialcrawl.dev';
      const headers = await getAdminHeaders();

      const testApifyToken = async (token: string) => {
        if (!token) return null;
        const res = await fetch('/api/test-apify', {
          method: 'POST',
          headers,
          body: JSON.stringify({ token, actorId: cleanActor })
        });
        const data = await safeReadJsonResponse(res, 'خطا در تست Apify');
        const nextStatus: 'active' | 'exhausted' | 'invalid' =
          res.ok && data.success ? 'active' : (data.data?.status === 'exhausted' ? 'exhausted' : 'invalid');
        return { ok: Boolean(res.ok && data.success), status: nextStatus, data };
      };

      const testSocialCrawlKey = async (apiKey: string) => {
        if (!apiKey) return null;
        const res = await fetch('/api/test-alt-api', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            provider: 'socialcrawl',
            endpointUrl: cleanEndpoint,
            apiKey,
            apiHeaderName: 'x-api-key',
            testUrl: altTestUrl.trim() || undefined
          })
        });
        const data = await safeReadJsonResponse(res, 'خطا در تست SocialCrawl');
        const nextStatus: 'active' | 'exhausted' | 'invalid' =
          res.ok && data.success ? 'active' : (data.data?.status === 'exhausted' ? 'exhausted' : 'invalid');
        return { ok: Boolean(res.ok && data.success), status: nextStatus, data };
      };

      const [res1, res2, resSc, resSc2] = await Promise.all([
        testApifyToken(t1),
        testApifyToken(t2),
        testSocialCrawlKey(scKey),
        testSocialCrawlKey(scKey2)
      ]);

      const nextRows = unifiedProviders.map((item) => {
        if (item.id !== row.id) return item;
        return {
          ...item,
          apifyApi1: res1
            ? {
                ...item.apifyApi1,
                status: res1.status,
                username: res1.data?.data?.username || item.apifyApi1.username,
                remainingCreditUsd:
                  typeof res1.data?.data?.remainingCreditUsd === 'number'
                    ? res1.data.data.remainingCreditUsd
                    : item.apifyApi1.remainingCreditUsd,
                monthlyUsageUsd:
                  typeof res1.data?.data?.monthlyUsageUsd === 'number'
                    ? res1.data.data.monthlyUsageUsd
                    : item.apifyApi1.monthlyUsageUsd,
                maxMonthlyUsageUsd:
                  typeof res1.data?.data?.maxMonthlyUsageUsd === 'number'
                    ? res1.data.data.maxMonthlyUsageUsd
                    : item.apifyApi1.maxMonthlyUsageUsd,
                lastError: res1.ok ? undefined : res1.data?.message
              }
            : item.apifyApi1,
          apifyApi2: res2
            ? {
                ...item.apifyApi2,
                status: res2.status,
                username: res2.data?.data?.username || item.apifyApi2.username,
                remainingCreditUsd:
                  typeof res2.data?.data?.remainingCreditUsd === 'number'
                    ? res2.data.data.remainingCreditUsd
                    : item.apifyApi2.remainingCreditUsd,
                monthlyUsageUsd:
                  typeof res2.data?.data?.monthlyUsageUsd === 'number'
                    ? res2.data.data.monthlyUsageUsd
                    : item.apifyApi2.monthlyUsageUsd,
                maxMonthlyUsageUsd:
                  typeof res2.data?.data?.maxMonthlyUsageUsd === 'number'
                    ? res2.data.data.maxMonthlyUsageUsd
                    : item.apifyApi2.maxMonthlyUsageUsd,
                lastError: res2.ok ? undefined : res2.data?.message
              }
            : item.apifyApi2,
          socialcrawl: resSc
            ? {
                ...item.socialcrawl,
                status: resSc.status,
                remainingCredits:
                  typeof resSc.data?.data?.remainingCredits === 'number'
                    ? resSc.data.data.remainingCredits
                    : item.socialcrawl.remainingCredits,
                lastError: resSc.ok ? undefined : resSc.data?.message
              }
            : item.socialcrawl,
          socialcrawl2: resSc2
            ? {
                ...(item.socialcrawl2 || { apiKey: scKey2 }),
                status: resSc2.status,
                remainingCredits:
                  typeof resSc2.data?.data?.remainingCredits === 'number'
                    ? resSc2.data.data.remainingCredits
                    : item.socialcrawl2?.remainingCredits,
                lastError: resSc2.ok ? undefined : resSc2.data?.message
              }
            : item.socialcrawl2
        };
      });

      await persistUnifiedProviders(nextRows, { showSavedBanner: false });

      setSlotTestFeedback((prev) => {
        const next = { ...prev };
        if (res1) next[`${row.id}::apify1`] = { ok: res1.ok, text: res1.ok ? (res1.data?.message || 'فعال') : (res1.data?.message || 'خطا') };
        if (res2) next[`${row.id}::apify2`] = { ok: res2.ok, text: res2.ok ? (res2.data?.message || 'فعال') : (res2.data?.message || 'خطا') };
        if (resSc) next[`${row.id}::sc`] = { ok: resSc.ok, text: resSc.ok ? (resSc.data?.message || 'فعال') : (resSc.data?.message || 'خطا') };
        if (resSc2) next[`${row.id}::sc2`] = { ok: resSc2.ok, text: resSc2.ok ? (resSc2.data?.message || 'فعال') : (resSc2.data?.message || 'خطا') };
        return next;
      });

      const summaryParts: string[] = [];
      if (res1) summaryParts.push(`apify api 1: ${res1.ok ? 'فعال' : res1.data?.message || 'خطا'}`);
      if (res2) summaryParts.push(`apify api 2: ${res2.ok ? 'فعال' : res2.data?.message || 'خطا'}`);
      if (resSc) summaryParts.push(`socialcrawl.dev 1: ${resSc.ok ? 'فعال' : resSc.data?.message || 'خطا'}`);
      if (resSc2) summaryParts.push(`socialcrawl.dev 2: ${resSc2.ok ? 'فعال' : resSc2.data?.message || 'خطا'}`);

      const anyOk = Boolean(res1?.ok || res2?.ok || resSc?.ok || resSc2?.ok);
      const allOk = [res1, res2, resSc, resSc2].filter(Boolean).every((r) => r?.ok);
      setProviderTestResult({
        ok: anyOk,
        message: `[${row.name || 'ردیف'}] ${allOk ? 'همه کلیدهای این سطر فعال و تایید شدند.' : 'بررسی کلیدهای سطر انجام شد.'}`,
        details: summaryParts.join(' | ')
      });
    } catch (err: any) {
      setProviderTestResult({
        ok: false,
        message: 'خطا در برقراری ارتباط با سرور تست',
        details: err?.message
      });
    } finally {
      setTestingScope(null);
    }
  };

  const handleTestAllUnifiedProviders = async () => {
    const apifyPayloadList: Array<{ id: string; token: string; actorId?: string; label?: string }> = [];
    const scPayloadList: Array<{ id: string; rowId: string; name?: string; apiKey: string }> = [];

    unifiedProviders.forEach((row, idx) => {
      const rowName = (row.name || '').trim() || `اکانت ${idx + 1}`;
      if (row.apifyApi1?.token?.trim()) {
        apifyPayloadList.push({
          id: `${row.id}::apify1`,
          token: row.apifyApi1.token.trim(),
          actorId: apifyActor,
          label: `${rowName} — apify api 1`
        });
      }
      if (row.apifyApi2?.token?.trim()) {
        apifyPayloadList.push({
          id: `${row.id}::apify2`,
          token: row.apifyApi2.token.trim(),
          actorId: apifyActor,
          label: `${rowName} — apify api 2`
        });
      }
      if (row.socialcrawl?.apiKey?.trim()) {
        scPayloadList.push({
          id: `${row.id}::sc`,
          rowId: row.id,
          name: `${rowName} (SC 1)`,
          apiKey: row.socialcrawl.apiKey.trim()
        });
      }
      if (row.socialcrawl2?.apiKey?.trim()) {
        scPayloadList.push({
          id: `${row.id}::sc2`,
          rowId: row.id,
          name: `${rowName} (SC 2)`,
          apiKey: row.socialcrawl2.apiKey.trim()
        });
      }
    });

    if (apifyPayloadList.length === 0 && scPayloadList.length === 0) {
      setProviderTestResult({
        ok: false,
        message: 'ابتدا حداقل یک کلید Apify یا SocialCrawl.dev در سطرها وارد کنید.'
      });
      return;
    }

    setTestingScope('ALL');
    setProviderTestResult(null);

    try {
      const cleanActor = (apifyActor || 'apify~instagram-scraper').trim() || 'apify~instagram-scraper';
      const cleanEndpoint = (altEndpointUrl || 'https://www.socialcrawl.dev').trim() || 'https://www.socialcrawl.dev';
      const headers = await getAdminHeaders();

      const [apifyData, scData] = await Promise.all([
        apifyPayloadList.length > 0
          ? fetch('/api/test-apify', {
              method: 'POST',
              headers,
              body: JSON.stringify({ testAll: true, tokens: apifyPayloadList, actorId: cleanActor })
            }).then((r) => safeReadJsonResponse(r, 'خطا در تست Apify'))
          : Promise.resolve(null),
        scPayloadList.length > 0
          ? fetch('/api/test-alt-api', {
              method: 'POST',
              headers,
              body: JSON.stringify({
                testAll: true,
                provider: 'socialcrawl',
                endpointUrl: cleanEndpoint,
                keys: scPayloadList
              })
            }).then((r) => safeReadJsonResponse(r, 'خطا در تست SocialCrawl'))
          : Promise.resolve(null)
      ]);

      const apifyMap = new Map<string, any>(
        Array.isArray(apifyData?.results) ? apifyData.results.map((r: any) => [r.id, r]) : []
      );
      const scMap = new Map<string, any>(
        Array.isArray(scData?.results) ? scData.results.map((r: any) => [r.id, r]) : []
      );

      const nextRows = unifiedProviders.map((row) => {
        const m1 = apifyMap.get(`${row.id}::apify1`);
        const m2 = apifyMap.get(`${row.id}::apify2`);
        const mSc = scMap.get(`${row.id}::sc`);
        const mSc2 = scMap.get(`${row.id}::sc2`);
        return {
          ...row,
          apifyApi1: m1
            ? {
                ...row.apifyApi1,
                status: m1.status || (m1.ok ? 'active' : 'invalid'),
                username: m1.username || row.apifyApi1.username,
                remainingCreditUsd: typeof m1.remainingCreditUsd === 'number' ? m1.remainingCreditUsd : row.apifyApi1.remainingCreditUsd,
                monthlyUsageUsd: typeof m1.monthlyUsageUsd === 'number' ? m1.monthlyUsageUsd : row.apifyApi1.monthlyUsageUsd,
                maxMonthlyUsageUsd: typeof m1.maxMonthlyUsageUsd === 'number' ? m1.maxMonthlyUsageUsd : row.apifyApi1.maxMonthlyUsageUsd,
                lastError: m1.ok ? undefined : m1.message
              }
            : row.apifyApi1,
          apifyApi2: m2
            ? {
                ...row.apifyApi2,
                status: m2.status || (m2.ok ? 'active' : 'invalid'),
                username: m2.username || row.apifyApi2.username,
                remainingCreditUsd: typeof m2.remainingCreditUsd === 'number' ? m2.remainingCreditUsd : row.apifyApi2.remainingCreditUsd,
                monthlyUsageUsd: typeof m2.monthlyUsageUsd === 'number' ? m2.monthlyUsageUsd : row.apifyApi2.monthlyUsageUsd,
                maxMonthlyUsageUsd: typeof m2.maxMonthlyUsageUsd === 'number' ? m2.maxMonthlyUsageUsd : row.apifyApi2.maxMonthlyUsageUsd,
                lastError: m2.ok ? undefined : m2.message
              }
            : row.apifyApi2,
          socialcrawl: mSc
            ? {
                ...row.socialcrawl,
                status: mSc.status || (mSc.ok ? 'active' : 'invalid'),
                remainingCredits: typeof mSc.remainingCredits === 'number' ? mSc.remainingCredits : row.socialcrawl.remainingCredits,
                lastError: mSc.ok ? undefined : mSc.message
              }
            : row.socialcrawl,
          socialcrawl2: mSc2
            ? {
                ...(row.socialcrawl2 || { apiKey: '' }),
                status: mSc2.status || (mSc2.ok ? 'active' : 'invalid'),
                remainingCredits: typeof mSc2.remainingCredits === 'number' ? mSc2.remainingCredits : row.socialcrawl2?.remainingCredits,
                lastError: mSc2.ok ? undefined : mSc2.message
              }
            : row.socialcrawl2
        };
      });

      await persistUnifiedProviders(nextRows, { showSavedBanner: false });

      setSlotTestFeedback((prev) => {
        const next = { ...prev };
        unifiedProviders.forEach((row) => {
          const m1 = apifyMap.get(`${row.id}::apify1`);
          const m2 = apifyMap.get(`${row.id}::apify2`);
          const mSc = scMap.get(`${row.id}::sc`);
          const mSc2 = scMap.get(`${row.id}::sc2`);
          if (m1) next[`${row.id}::apify1`] = { ok: Boolean(m1.ok), text: m1.message || (m1.ok ? 'فعال' : 'نامعتبر') };
          if (m2) next[`${row.id}::apify2`] = { ok: Boolean(m2.ok), text: m2.message || (m2.ok ? 'فعال' : 'نامعتبر') };
          if (mSc) next[`${row.id}::sc`] = { ok: Boolean(mSc.ok), text: mSc.message || (mSc.ok ? 'فعال' : 'نامعتبر') };
          if (mSc2) next[`${row.id}::sc2`] = { ok: Boolean(mSc2.ok), text: mSc2.message || (mSc2.ok ? 'فعال' : 'نامعتبر') };
        });
        return next;
      });

      const parts: string[] = [];
      if (apifyData?.message) parts.push(`Apify: ${apifyData.message}`);
      if (scData?.message) parts.push(`SocialCrawl: ${scData.message}`);
      const anyOk = Boolean((apifyData?.activeCount || 0) > 0 || (scData?.activeCount || 0) > 0);
      setProviderTestResult({
        ok: anyOk,
        message: 'بررسی هم‌زمان همه کلیدهای Apify و SocialCrawl.dev انجام شد.',
        details: parts.join(' | ')
      });
    } catch (err: any) {
      setProviderTestResult({
        ok: false,
        message: 'خطا در برقراری ارتباط با سرور تست',
        details: err?.message
      });
    } finally {
      setTestingScope(null);
    }
  };

  const handleSaveCdnSettings = async () => {
    const cleanCdnToken = cdnToken.trim();
    const cleanCdnEndpoint = cdnEndpoint.trim();
    saveCDNConfig({ endpointUrl: cleanCdnEndpoint, apiToken: cleanCdnToken });
    const updated = {
      ...siteSettings,
      cdnSecret: cleanCdnToken,
      cdnEndpoint: cleanCdnEndpoint
    };
    onUpdateSiteSettings(updated);
    try {
      const res = await fetch('/api/site-settings', {
        method: 'POST',
        headers: await getAdminHeaders(),
        body: JSON.stringify({
          cdnSecret: cleanCdnToken,
          cdnEndpoint: cleanCdnEndpoint
        })
      });
      if (!res.ok) {
        alert(`خطا در ذخیره تنظیمات CDN روی سرور (کد ${res.status})`);
        return;
      }
      setCdnSaveSuccess(true);
      setTimeout(() => setCdnSaveSuccess(false), 2500);
      fetchCdnQueueStatus(true);
    } catch {
      alert('خطا در ارتباط با سرور هنگام ذخیره تنظیمات CDN');
    }
  };

  const handleStartImageMigration = async () => {
    const needsCdnMigration = (raw?: string | null): boolean => {
      const clean = String(raw || '').trim();
      if (!clean || clean.startsWith('data:') || clean.startsWith('blob:')) return false;
      if (clean.includes('upc.geekclub.ir/uploads/')) return true;
      return !clean.includes('upc.geekclub.ir');
    };

    const unmigratedItems = contents.filter(
      (item) =>
        needsCdnMigration(item.thumbnail) ||
        needsCdnMigration(item.videoUrl) ||
        (Array.isArray(item.slides) &&
          item.slides.some((s) => needsCdnMigration(s?.url) || needsCdnMigration(s?.thumbnail)))
    );

    if (unmigratedItems.length === 0) {
      setMigrationLogs(['تمام تصاویر و ویدیوهای موجود در حال حاضر روی CDN اختصاصی (upc.geekclub.ir) قرار دارند.']);
      setMigrationStatus({
        current: 0,
        total: 0,
        currentTitle: 'تمامی رسانه‌ها روی CDN قرار دارند',
        completed: true
      });
      return;
    }

    setIsMigratingImages(true);
    setMigrationStatus({
      current: 0,
      total: unmigratedItems.length,
      currentTitle: unmigratedItems[0]?.title || unmigratedItems[0]?.url || '',
      completed: false
    });
    setMigrationLogs([`شروع بررسی و انتقال رسانه برای ${unmigratedItems.length} محتوا به CDN اختصاصی...`]);

    let updatedList = [...contents];
    let transferredCount = 0;
    let totalFilesOnCdn = 0;
    let totalVpsFallback = 0;

    for (let i = 0; i < unmigratedItems.length; i++) {
      const item = unmigratedItems[i];
      const itemLabel = item.title || item.url || item.id;
      setMigrationStatus({
        current: i + 1,
        total: unmigratedItems.length,
        currentTitle: itemLabel,
        completed: false
      });

      try {
        const res = await fetch('/api/admin/migrate-content-media', {
          method: 'POST',
          headers: await getAdminHeaders(),
          body: JSON.stringify({ id: item.id })
        });
        const json = await safeReadJsonResponse(res, 'خطا در انتقال رسانه به CDN');
        if (res.ok && json?.success && json?.item) {
          if (json.changed) {
            transferredCount++;
            totalFilesOnCdn += Number(json.cdnUploadedCount || 0);
            totalVpsFallback += Number(json.vpsFallbackCount || 0);
            updatedList = updatedList.map((c) => (c.id === item.id ? { ...c, ...json.item } : c));
            setMigrationLogs((prev) => [
              `[${i + 1}/${unmigratedItems.length}] "${itemLabel}": ${json.cdnUploadedCount || 0} فایل به CDN منتقل شد${json.vpsFallbackCount ? ` (${json.vpsFallbackCount} فایل موقت روی VPS)` : ''}.`,
              ...prev
            ]);
          } else {
            setMigrationLogs((prev) => [
              `[${i + 1}/${unmigratedItems.length}] "${itemLabel}": فایلی برای انتقال یافت نشد یا منبع در دسترس نبود.`,
              ...prev
            ]);
          }
        } else {
          setMigrationLogs((prev) => [
            `[${i + 1}/${unmigratedItems.length}] خطا در انتقال "${itemLabel}": ${json?.error || `کد ${res.status}`}`,
            ...prev
          ]);
        }
      } catch (err: any) {
        setMigrationLogs((prev) => [
          `[${i + 1}/${unmigratedItems.length}] خطا در انتقال "${itemLabel}": ${err?.message || 'خطای شبکه'}`,
          ...prev
        ]);
      }
    }

    if (onUpdateContents && transferredCount > 0) {
      onUpdateContents(updatedList);
    }

    setIsMigratingImages(false);
    setMigrationStatus({
      current: unmigratedItems.length,
      total: unmigratedItems.length,
      currentTitle: 'عملیات انتقال به پایان رسید',
      completed: true
    });
    setMigrationLogs((prev) => [
      `پایان عملیات: ${transferredCount} محتوا بروزرسانی شد (${totalFilesOnCdn} فایل روی CDN${totalVpsFallback ? ` و ${totalVpsFallback} فایل ذخیره موقت روی VPS` : ''}).`,
      ...prev
    ]);
  };

  // Backup & Restore Handlers
  const handleExportBackup = async () => {
    setIsExportingDb(true);
    try {
      const data = await api.exportDatabase();
      if (data) {
        const jsonStr = JSON.stringify(data, null, 2);
        const blob = new Blob([jsonStr], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `geekclub_full_backup_${new Date().toISOString().slice(0, 10)}.json`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
      }
    } catch (err: any) {
      console.error('Export backup failed:', err);
    } finally {
      setIsExportingDb(false);
    }
  };

  const handleImportFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsImportingDb(true);
    setImportMessage(null);

    try {
      const text = await file.text();
      const json = JSON.parse(text);
      const res = await api.importDatabase(json);
      if (res.success) {
        setImportMessage({ success: true, text: res.message || 'اطلاعات با موفقیت بازیابی شد.' });
        if (onUpdateContents && json.contents && Array.isArray(json.contents)) {
          onUpdateContents(json.contents);
        }
      } else {
        setImportMessage({ success: false, text: res.message || 'فرمت فایل پشتیبان معتبر نیست.' });
      }
    } catch (err: any) {
      setImportMessage({ success: false, text: 'خطا در خواندن فایل JSON پشتیبان: ' + err.message });
    } finally {
      setIsImportingDb(false);
    }
  };

  const handleMergeSeeds = async () => {
    setIsMergingSeeds(true);
    setMergeMessage(null);
    try {
      const res = await api.mergeSeeds();
      if (res.success) {
        setMergeMessage({ success: true, text: res.message || 'داده‌های اولیه با موفقیت ادغام شدند.' });
        const latest = await api.getContents();
        if (onUpdateContents) onUpdateContents(latest);
      } else {
        setMergeMessage({ success: false, text: res.message || 'خطا در ادغام.' });
      }
    } catch (err: any) {
      setMergeMessage({ success: false, text: err.message });
    } finally {
      setIsMergingSeeds(false);
    }
  };

  // Fullscreen state & effect
  const [isBrowserFullscreen, setIsBrowserFullscreen] = useState(
    typeof document !== 'undefined' ? Boolean(document.fullscreenElement) : false
  );

  useEffect(() => {
    const handleFullscreenChange = () => {
      setIsBrowserFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => {
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
    };
  }, []);

  const toggleBrowserFullscreen = () => {
    try {
      if (!document.fullscreenElement) {
        document.documentElement.requestFullscreen().catch(() => {});
      } else {
        if (document.exitFullscreen) {
          document.exitFullscreen().catch(() => {});
        }
      }
    } catch (e) {
      console.warn('Fullscreen toggle error:', e);
    }
  };

  // Deduplicate users by uid to prevent React duplicate-key warnings
  const uniqueUsersList = React.useMemo(() => {
    const map = new Map<string, UserProfile>();
    for (const u of usersList) {
      if (u && u.uid && !map.has(u.uid)) {
        map.set(u.uid, u);
      }
    }
    return Array.from(map.values());
  }, [usersList]);

  if (!isOpen) return null;

  // Current authoritative contents for the admin panel
  const currentContents = panelContents.length > 0 ? panelContents : contents;

  // Counts
  const activeCount = currentContents.filter((c) => !c.isDeleted && !c.isArchived && c.approvalStatus !== 'pending' && c.approvalStatus !== 'rejected').length;
  const pendingCount = currentContents.filter((c) => !c.isDeleted && !c.isArchived && c.approvalStatus === 'pending').length;
  const trashCount = currentContents.filter((c) => c.isDeleted || c.isArchived).length;
  const pendingFeedbackCount = feedbackList.filter((f) => f.status === 'pending').length;

  const autoApprovedUsersCount = uniqueUsersList.filter((u) => u.autoApproveContent || u.isAdmin).length;
  const needApprovalUsersCount = uniqueUsersList.filter((u) => !u.autoApproveContent && !u.isAdmin).length;

  // Filtered contents
  const filteredContents = currentContents.filter((c) => {
    if (contentFilter === 'active' && ((c.isDeleted || c.isArchived) || c.approvalStatus === 'pending' || c.approvalStatus === 'rejected')) {
      return false;
    }
    if (contentFilter === 'pending' && ((c.isDeleted || c.isArchived) || c.approvalStatus !== 'pending')) {
      return false;
    }
    if (contentFilter === 'trash' && !c.isDeleted && !c.isArchived) {
      return false;
    }
    if (contentSearch.trim()) {
      const q = contentSearch.toLowerCase().trim();
      const matchTitle = c.title.toLowerCase().includes(q);
      const matchAuthor = c.author.name.toLowerCase().includes(q);
      return matchTitle || matchAuthor;
    }
    return true;
  });

  // Filtered users
  const filteredUsers = uniqueUsersList.filter((u) => {
    if (userFilter === 'auto_approved' && (!u.autoApproveContent && !u.isAdmin)) return false;
    if (userFilter === 'need_approval' && (u.autoApproveContent || u.isAdmin)) return false;
    if (userFilter === 'admins' && !u.isAdmin) return false;
    if (userSearch.trim()) {
      const q = userSearch.toLowerCase().trim();
      const matchName = u.displayName.toLowerCase().includes(q);
      const matchUser = u.username.toLowerCase().includes(q);
      const matchEmail = u.email.toLowerCase().includes(q);
      return matchName || matchUser || matchEmail;
    }
    return true;
  });

  // Filtered feedback
  const filteredFeedback = feedbackList.filter((fb) => {
    if (feedbackStatusFilter === 'all') return true;
    return fb.status === feedbackStatusFilter;
  });

  const handleSendBroadcast = (e: React.FormEvent) => {
    e.preventDefault();
    if (!msgSubject.trim() || !msgContent.trim()) return;

    onSendAdminMessage({
      sender: {
        name: 'مدیریت ارشد گیک کلاب',
        avatar: user?.photoURL || 'https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?auto=format&fit=crop&w=150&q=80',
        isSystemAdmin: true,
        role: 'ادمین وبسایت'
      },
      subject: msgSubject.trim(),
      content: msgContent.trim(),
      type: 'admin'
    });

    setBroadcastSent(true);
    setTimeout(() => {
      setBroadcastSent(false);
      setMsgSubject('');
      setMsgContent('');
    }, 2000);
  };

  return (
    <div 
      className="gc-admin-shell fixed inset-0 z-50 w-screen h-screen flex flex-col overflow-hidden animate-in fade-in duration-200"
      dir="rtl"
      onClick={onClose}
    >
      <div 
        className="gc-admin-container w-full h-full flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Fullscreen Top Header */}
        <div className="gc-admin-header-bar px-4 sm:px-6 lg:px-8 py-3.5 sm:py-4 border-b flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className="gc-admin-header-badge w-10 h-10 sm:w-11 sm:h-11 rounded-2xl flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5 sm:w-6 sm:h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-sm sm:text-lg font-black gc-admin-text">
                  پنل مدیریت و نظارت کل گیک کلاب
                </h3>
                <span className="gc-admin-meta-badge text-[10px] font-bold px-2 py-0.5 rounded-md inline-flex items-center gap-1">
                  مدیر سیستم
                </span>
              </div>
              <p className="text-xs gc-admin-muted hidden sm:block mt-0.5">
                مدیریت انتشار، نظارت بر پست‌های معلق، سطوح دسترسی کاربران، تنظیمات و سطل بازیافت
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Toggle Browser Fullscreen Button */}
            <button
              type="button"
              onClick={toggleBrowserFullscreen}
              className="gc-admin-header-secondary-btn px-3 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer"
              title={isBrowserFullscreen ? 'خروج از حالت تمام‌صفحه مرورگر' : 'ورود به حالت تمام‌صفحه مرورگر'}
            >
              {isBrowserFullscreen ? (
                <>
                  <Minimize2 className="w-4 h-4" />
                  <span className="hidden md:inline">کوچک‌نمایی</span>
                </>
              ) : (
                <>
                  <Maximize2 className="w-4 h-4" />
                  <span className="hidden md:inline">تمام‌صفحه مرورگر</span>
                </>
              )}
            </button>

            {/* Back to Site Button */}
            <button
              type="button"
              onClick={onClose}
              className="gc-admin-header-primary-btn px-3.5 py-2 rounded-xl font-bold text-xs flex items-center gap-2 transition cursor-pointer active:scale-95"
              title="بستن پنل و بازگشت به صفحه اصلی سایت"
            >
              <Home className="w-4 h-4" />
              <span>خروج</span>
              <X className="w-4 h-4 ml-0.5" />
            </button>
          </div>
        </div>

        {/* Main Body Layout: Right Sidebar (admin-sidebar-nav) & Left Content Area */}
        <div className="flex-1 flex flex-col md:flex-row overflow-hidden" dir="rtl">
          {/* Vertical Right Sidebar Nav */}
          <nav 
            id="admin-sidebar-nav" 
            className="w-full md:w-64 sm:w-72 border-b md:border-b-0 md:border-l p-3 sm:p-4 space-y-1.5 shrink-0 overflow-y-auto admin-sidebar-nav"
            dir="rtl"
          >
            <button
              type="button"
              id="admin-tab-btn-dashboard"
              onClick={() => setActiveTab('dashboard')}
              className={`btn-admin-sidebar-tab admin-tab-btn-dashboard w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl transition text-xs font-semibold text-right cursor-pointer ${
                activeTab === 'dashboard' ? 'gc-admin-tab-active font-bold' : ''
              }`}
            >
              <div className="flex items-center gap-2.5">
                <LayoutDashboard className="w-4 h-4 shrink-0" />
                <span>داشبورد و وضعیت</span>
              </div>
            </button>

            <button
              type="button"
              id="admin-tab-btn-contents"
              onClick={() => setActiveTab('contents')}
              className={`btn-admin-sidebar-tab admin-tab-btn-contents w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl transition text-xs font-semibold text-right cursor-pointer ${
                activeTab === 'contents' ? 'gc-admin-tab-active font-bold' : ''
              }`}
            >
              <div className="flex items-center gap-2.5">
                <Layers className="w-4 h-4 shrink-0" />
                <span>مدیریت محتوا</span>
              </div>
            </button>

            <div className="space-y-1">
              <button
                type="button"
                id="admin-tab-btn-batch-import"
                onClick={() => setActiveTab('batch_import')}
                className={`btn-admin-sidebar-tab admin-tab-btn-batch-import w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl transition text-xs font-semibold text-right cursor-pointer ${
                  activeTab === 'batch_import' ? 'gc-admin-tab-active font-bold' : ''
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <FilePlus2 className="w-4 h-4 shrink-0" />
                  <span>درون‌ریزی گروهی منابع</span>
                </div>
              </button>

              <div className="mr-3 pr-2.5 border-r gc-admin-divider space-y-1">
                <button
                  type="button"
                  id="admin-subtab-batch-source"
                  disabled={isFetchingBatch || isImportingBatch}
                  onClick={() => selectBatchSubPage('source')}
                  className={`w-full flex items-center gap-2 px-3 py-1.5 rounded-lg transition text-[11px] font-semibold text-right cursor-pointer disabled:opacity-50 ${
                    activeTab === 'batch_import' && batchImportMode === 'source'
                      ? 'gc-admin-badge-accent font-bold'
                      : 'gc-admin-muted hover:gc-admin-text'
                  }`}
                >
                  <Globe className="w-3.5 h-3.5 shrink-0" />
                  <span>استخراج از یک منبع / کانال</span>
                </button>

                <button
                  type="button"
                  id="admin-subtab-batch-bulk"
                  disabled={isFetchingBatch || isImportingBatch}
                  onClick={() => selectBatchSubPage('bulk_urls')}
                  className={`w-full flex items-center gap-2 px-3 py-1.5 rounded-lg transition text-[11px] font-semibold text-right cursor-pointer disabled:opacity-50 ${
                    activeTab === 'batch_import' && batchImportMode === 'bulk_urls'
                      ? 'gc-admin-badge-accent font-bold'
                      : 'gc-admin-muted hover:gc-admin-text'
                  }`}
                >
                  <Link2 className="w-3.5 h-3.5 shrink-0" />
                  <span>درون‌ریزی چند لینک (Bulk)</span>
                </button>

                <button
                  type="button"
                  id="admin-subtab-batch-autofeed"
                  disabled={isFetchingBatch || isImportingBatch}
                  onClick={() => selectBatchSubPage('auto_feed')}
                  className={`w-full flex items-center gap-2 px-3 py-1.5 rounded-lg transition text-[11px] font-semibold text-right cursor-pointer disabled:opacity-50 ${
                    activeTab === 'batch_import' && batchImportMode === 'auto_feed'
                      ? 'gc-admin-badge-accent font-bold'
                      : 'gc-admin-muted hover:gc-admin-text'
                  }`}
                >
                  <Rss className="w-3.5 h-3.5 shrink-0" />
                  <span>فیدخوان خودکار</span>
                </button>
              </div>
            </div>

            <button
              type="button"
              id="composio-tab-btn"
              onClick={() => setActiveTab('composio')}
              className={`btn-admin-sidebar-tab composio-tab-btn w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl transition text-xs font-semibold text-right cursor-pointer ${
                activeTab === 'composio' ? 'gc-admin-tab-active font-bold' : ''
              }`}
            >
              <div className="flex items-center gap-2.5">
                <Instagram className="w-4 h-4 shrink-0" />
                <span>اتصال اینستاگرام (Composio)</span>
              </div>
            </button>

            <div className="space-y-1">
              <button
                type="button"
                id="admin-tab-btn-users"
                onClick={() => setActiveTab('users')}
                className={`btn-admin-sidebar-tab admin-tab-btn-users w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl transition text-xs font-semibold text-right cursor-pointer ${
                  activeTab === 'users' ? 'gc-admin-tab-active font-bold' : ''
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <Users className="w-4 h-4 shrink-0" />
                  <span>مدیریت کاربران</span>
                </div>
              </button>

              <div className="mr-3 pr-2.5 border-r gc-admin-divider space-y-1">
                <button
                  type="button"
                  id="admin-subtab-users-list"
                  onClick={() => selectUsersSubPage('list')}
                  className={`w-full flex items-center gap-2 px-3 py-1.5 rounded-lg transition text-[11px] font-semibold text-right cursor-pointer ${
                    activeTab === 'users' && usersSubPage === 'list'
                      ? 'gc-admin-badge-accent font-bold'
                      : 'gc-admin-muted hover:gc-admin-text'
                  }`}
                >
                  <UserCheck className="w-3.5 h-3.5 shrink-0" />
                  <span>لیست کاربران و انتشار مستقیم</span>
                </button>

                <button
                  type="button"
                  id="admin-subtab-users-groups"
                  onClick={() => selectUsersSubPage('groups')}
                  className={`w-full flex items-center gap-2 px-3 py-1.5 rounded-lg transition text-[11px] font-semibold text-right cursor-pointer ${
                    activeTab === 'users' && usersSubPage === 'groups'
                      ? 'gc-admin-badge-accent font-bold'
                      : 'gc-admin-muted hover:gc-admin-text'
                  }`}
                >
                  <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                  <span>گروه‌بندی و دسترسی کاربران</span>
                </button>
              </div>
            </div>

            <button
              type="button"
              id="admin-tab-btn-database"
              onClick={() => setActiveTab('database')}
              className={`btn-admin-sidebar-tab admin-tab-btn-database w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl transition text-xs font-semibold text-right cursor-pointer ${
                activeTab === 'database' ? 'gc-admin-tab-active font-bold' : ''
              }`}
            >
              <div className="flex items-center gap-2.5">
                <Database className="w-4 h-4 shrink-0" />
                <span>پایداری و پشتیبان‌گیری</span>
              </div>
            </button>

            <button
              type="button"
              id="admin-tab-btn-diagnostic"
              onClick={() => setActiveTab('diagnostic')}
              className={`btn-admin-sidebar-tab admin-tab-btn-diagnostic w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl transition text-xs font-semibold text-right cursor-pointer ${
                activeTab === 'diagnostic' ? 'gc-admin-tab-active font-bold' : ''
              }`}
            >
              <div className="flex items-center gap-2.5">
                <ShieldAlert className="w-4 h-4 shrink-0" />
                <span>تست جامع و دیباگر</span>
              </div>
              {failedDownloadsSummary.failedCount > 0 && (
                <span className="gc-badge-danger px-1.5 py-0.5 rounded-md text-[10px] font-bold tabular-nums">
                  {failedDownloadsSummary.failedCount}
                </span>
              )}
            </button>

            <button
              type="button"
              id="admin-tab-btn-instagram-debug"
              onClick={() => setActiveTab('instagram_debug')}
              className={`btn-admin-sidebar-tab admin-tab-btn-instagram-debug w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl transition text-xs font-semibold text-right cursor-pointer ${
                activeTab === 'instagram_debug' ? 'gc-admin-tab-active font-bold' : ''
              }`}
            >
              <div className="flex items-center gap-2.5">
                <Instagram className="w-4 h-4 shrink-0" />
                <span>دیباگر اینستاگرام</span>
              </div>
            </button>

            <button
              type="button"
              id="admin-tab-btn-settings"
              onClick={() => setActiveTab('settings')}
              className={`btn-admin-sidebar-tab admin-tab-btn-settings w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl transition text-xs font-semibold text-right cursor-pointer ${
                activeTab === 'settings' ? 'gc-admin-tab-active font-bold' : ''
              }`}
            >
              <div className="flex items-center gap-2.5">
                <Settings className="w-4 h-4 shrink-0" />
                <span>تنظیمات، Apify و CDN</span>
              </div>
            </button>

            <button
              type="button"
              id="admin-tab-btn-typography"
              onClick={() => setActiveTab('typography')}
              className={`btn-admin-sidebar-tab admin-tab-btn-typography w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl transition text-xs font-semibold text-right cursor-pointer ${
                activeTab === 'typography' ? 'gc-admin-tab-active font-bold' : ''
              }`}
            >
              <div className="flex items-center gap-2.5">
                <Type className="w-4 h-4 shrink-0" />
                <span>مدیریت تایپوگرافی و استایل</span>
              </div>
            </button>

            <button
              type="button"
              id="admin-tab-btn-rss"
              onClick={() => setActiveTab('rss')}
              className={`btn-admin-sidebar-tab admin-tab-btn-rss w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl transition text-xs font-semibold text-right cursor-pointer ${
                activeTab === 'rss' ? 'gc-admin-tab-active font-bold' : ''
              }`}
            >
              <div className="flex items-center gap-2.5">
                <Rss className="w-4 h-4 shrink-0" />
                <span>فید خبرخوان RSS</span>
              </div>
            </button>

            <button
              type="button"
              id="admin-tab-btn-feedback"
              onClick={() => setActiveTab('feedback')}
              className={`btn-admin-sidebar-tab admin-tab-btn-feedback w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl transition text-xs font-semibold text-right cursor-pointer ${
                activeTab === 'feedback' ? 'gc-admin-tab-active font-bold' : ''
              }`}
            >
              <div className="flex items-center gap-2.5">
                <MessageSquarePlus className="w-4 h-4 shrink-0" />
                <span>انتقادات و پیشنهادات</span>
              </div>
            </button>

            <button
              type="button"
              id="admin-tab-btn-broadcast"
              onClick={() => setActiveTab('broadcast')}
              className={`btn-admin-sidebar-tab admin-tab-btn-broadcast w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl transition text-xs font-semibold text-right cursor-pointer ${
                activeTab === 'broadcast' ? 'gc-admin-tab-active font-bold' : ''
              }`}
            >
              <div className="flex items-center gap-2.5">
                <Send className="w-4 h-4 shrink-0" />
                <span>ارسال پیام همگانی</span>
              </div>
            </button>
          </nav>

          {/* Tab Content Area */}
          <div className="gc-admin-main-pane flex-1 overflow-y-auto p-4 sm:p-6 lg:p-8">
            <div className="w-full">

            {/* 1. Dashboard Tab */}
            {activeTab === 'dashboard' && (
              <div className="space-y-6">
                {/* Metric Cards Grid */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4">
                  <div className="gc-admin-stat-card p-4 rounded-2xl space-y-1.5">
                    <span className="text-xs font-semibold gc-admin-muted block">محتواهای فعال و منتشرشده</span>
                    <div className="text-2xl sm:text-3xl font-black gc-admin-text tabular-nums">{activeCount}</div>
                    <span className="text-[11px] gc-admin-muted block">نمایش عمومی در سایت</span>
                  </div>

                  <div 
                    onClick={() => {
                      setActiveTab('contents');
                      setContentFilter('pending');
                    }}
                    className={`gc-admin-stat-card gc-admin-stat-card-interactive p-4 rounded-2xl space-y-1.5 cursor-pointer transition ${
                      pendingCount > 0 ? 'gc-admin-card-highlight' : ''
                    }`}
                  >
                    <span className="text-xs font-semibold gc-admin-muted block">در انتظار تایید ادمین</span>
                    <div className={`text-2xl sm:text-3xl font-black tabular-nums ${pendingCount > 0 ? 'gc-admin-accent-text' : 'gc-admin-text'}`}>{pendingCount}</div>
                    <span className="text-[11px] gc-admin-muted block">بررسی و تایید انتشار ←</span>
                  </div>

                  <div className="gc-admin-stat-card p-4 rounded-2xl space-y-1.5">
                    <span className="text-xs font-semibold gc-admin-muted block">سطل بازیافت (حذف نرم)</span>
                    <div className="text-2xl sm:text-3xl font-black gc-admin-text tabular-nums">{trashCount}</div>
                    <span className="text-[11px] gc-admin-muted block">قابل بازگردانی مجدد</span>
                  </div>

                  <div 
                    onClick={() => setActiveTab('users')}
                    className="gc-admin-stat-card gc-admin-stat-card-interactive p-4 rounded-2xl space-y-1.5 cursor-pointer transition"
                  >
                    <span className="text-xs font-semibold gc-admin-muted block">کاربران ثبت‌نام شده</span>
                    <div className="text-2xl sm:text-3xl font-black gc-admin-text tabular-nums">{usersList.length}</div>
                    <span className="text-[11px] gc-admin-muted block">
                      {autoApprovedUsersCount} کاربر با انتشار مستقیم
                    </span>
                  </div>
                </div>

                {failedDownloadsSummary.failedCount > 0 && (
                  <div className="gc-admin-notice p-3.5 rounded-2xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs">
                    <div className="flex items-center gap-2.5">
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                      <span className="font-bold">
                        {failedDownloadsSummary.failedCount} لینک با خطای دانلود ثبت شده است (همراه با API استفاده‌شده و دکمه تلاش مجدد).
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveTab('diagnostic')}
                      className="gc-admin-primary-btn px-3 py-1.5 rounded-xl text-xs font-bold shrink-0 cursor-pointer"
                    >
                      مشاهده گزارش و تلاش مجدد
                    </button>
                  </div>
                )}

                {/* Main Quick Toggle: Content Approval Mode */}
                <div className="gc-admin-card p-5 rounded-2xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                  <div className="space-y-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      <ShieldAlert className="w-5 h-5 gc-admin-accent-text shrink-0" />
                      <h4 className="text-sm font-bold gc-admin-text">
                        وضعیت تأیید محتوا قبل از انتشار در سایت
                      </h4>
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded-md ${
                        siteSettings.requireContentApproval ? 'gc-admin-badge-accent' : 'gc-admin-meta-badge'
                      }`}>
                        {siteSettings.requireContentApproval ? 'تایید دستی فعال است' : 'انتشار مستقیم و آزاد'}
                      </span>
                    </div>
                    <p className="text-xs gc-admin-muted leading-relaxed max-w-2xl">
                      {siteSettings.requireContentApproval
                        ? 'محتوای ارسالی توسط اعضای عادی سایت نیازمند بررسی و تأیید در پنل مدیریت است، به جز کاربرانی که در تب «مدیریت کاربران» دسترسی انتشار مستقیم دارند.'
                        : 'تمامی محتواهای ثبت‌شده توسط تمام کاربران بلافاصله و بدون وقفه در سایت منتشر می‌شوند.'}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => onUpdateSiteSettings({
                      ...siteSettings,
                      requireContentApproval: !siteSettings.requireContentApproval
                    })}
                    className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-2 transition active:scale-95 cursor-pointer shrink-0 ${
                      siteSettings.requireContentApproval
                        ? 'gc-admin-primary-btn'
                        : 'gc-admin-secondary-btn'
                    }`}
                  >
                    {siteSettings.requireContentApproval ? (
                      <>
                        <ToggleRight className="w-5 h-5" />
                        تایید محتوا: فعال
                      </>
                    ) : (
                      <>
                        <ToggleLeft className="w-5 h-5" />
                        تایید محتوا: غیرفعال
                      </>
                    )}
                  </button>
                </div>

                {/* Composio Instagram Quick Access Banner Card */}
                <div className="gc-admin-card p-5 rounded-2xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                  <div className="flex items-center gap-3.5">
                    <div className="gc-admin-icon-accent w-11 h-11 rounded-xl flex items-center justify-center shrink-0">
                      <Instagram className="w-5 h-5" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <h4 className="text-sm sm:text-base font-black gc-admin-text">
                          همگام‌سازی و اتصال اینستاگرام Composio.dev
                        </h4>
                        <span className="gc-admin-meta-badge text-[10px] font-mono font-bold px-2 py-0.5 rounded-md">
                          @esmaeelgray
                        </span>
                      </div>
                      <p className="text-xs gc-admin-muted mt-0.5">
                        استخراج خودکار پست‌ها و ریلزهای اکانت esmaeelgray و انتشار فوری با اکانت ادمین
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={handleRunComposioSyncNow}
                      disabled={isRunningComposioSync}
                      className="gc-admin-primary-btn px-4 py-2.5 disabled:opacity-50 font-bold text-xs rounded-xl flex items-center gap-1.5 transition active:scale-95 cursor-pointer"
                    >
                      <RefreshCw className={`w-4 h-4 ${isRunningComposioSync ? 'animate-spin' : ''}`} />
                      <span>{isRunningComposioSync ? 'در حال دریافت...' : 'انتشار فوری پست‌های جدید'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setActiveTab('composio')}
                      className="gc-admin-secondary-btn px-4 py-2.5 font-bold text-xs rounded-xl flex items-center gap-1.5 transition cursor-pointer"
                    >
                      <Settings className="w-4 h-4" />
                      <span>تنظیمات Composio</span>
                    </button>
                  </div>
                </div>

                {/* Quick Actions & Guidelines */}
                <div className="gc-admin-card p-5 rounded-2xl space-y-3">
                  <h4 className="text-sm font-bold gc-admin-text flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 gc-admin-accent-text" />
                    راهنمای مدیریت دسترسی‌ها و محتوا
                  </h4>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs leading-relaxed">
                    <div className="gc-admin-inset p-3.5 rounded-xl space-y-1.5">
                      <span className="font-bold gc-admin-text text-xs block">کاربران با انتشار مستقیم</span>
                      <p className="gc-admin-muted">شما می‌توانید در تب <strong className="gc-admin-text">«مدیریت کاربران»</strong>، به نویسندگان معتمد، تیم تحریریه یا کاربران ویژه، دسترسی <strong className="gc-admin-text">انتشار مستقیم بدون تایید</strong> اعطا کنید تا حتی در زمان فعال بودن تایید محتوا، پست‌هایشان فوراً پخش شود.</p>
                    </div>
                    <div className="gc-admin-inset p-3.5 rounded-xl space-y-1.5">
                      <span className="font-bold gc-admin-text text-xs block">سطل بازیافت محتوا</span>
                      <p className="gc-admin-muted">هر محتوایی که توسط مدیر یا منتشرکننده حذف شود، در حافظه سیستم باقی می‌ماند و در تب <strong className="gc-admin-text">«مدیریت محتوا»</strong> قابل بازیابی است.</p>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* 2. Contents & Moderation Tab */}
            {activeTab === 'contents' && (
              <div className="space-y-4">
                {/* Content Moderation & Publishing Settings */}
                <div className="gc-admin-card p-5 rounded-2xl space-y-4">
                  <div className="flex items-center gap-3 border-b gc-admin-divider pb-3">
                    <div className="gc-admin-icon-accent p-2.5 rounded-xl shrink-0">
                      <Settings className="w-6 h-6" />
                    </div>
                    <div>
                      <h4 className="text-sm sm:text-base font-bold gc-admin-text">
                        تنظیمات نظارت و انتشار محتوا
                      </h4>
                      <p className="text-xs gc-admin-muted">کنترل پیش‌فرض نحوه تایید و انتشار پست‌های کاربران</p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                    <div className="gc-admin-inset p-4 rounded-xl flex items-center justify-between gap-4">
                      <div>
                        <span className="text-xs sm:text-sm font-bold gc-admin-text block">
                          فعال‌سازی تأیید محتوا پیش از انتشار عمومی
                        </span>
                        <p className="text-[11px] gc-admin-muted mt-0.5">
                          در صورت فعال بودن، پست‌های کاربران عادی پس از بررسی ادمین در سایت قرار می‌گیرند.
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={() => onUpdateSiteSettings({
                          ...siteSettings,
                          requireContentApproval: !siteSettings.requireContentApproval
                        })}
                        className={`p-1 text-2xl transition cursor-pointer shrink-0 ${
                          siteSettings.requireContentApproval ? 'gc-admin-toggle-on' : 'gc-admin-toggle-off'
                        }`}
                      >
                        {siteSettings.requireContentApproval ? <ToggleRight className="w-9 h-9" /> : <ToggleLeft className="w-9 h-9" />}
                      </button>
                    </div>

                    <div className="gc-admin-inset p-4 rounded-xl flex items-center justify-between gap-4">
                      <div>
                        <span className="text-xs sm:text-sm font-bold gc-admin-text block">
                          امکان افزودن پست و کانال تلگرام
                        </span>
                        <p className="text-[11px] gc-admin-muted mt-0.5">
                          فعال‌سازی ثبت لینک‌های پست تلگرام و دریافت مستقیم متن، تصویر یا ویدیوی آن توسط کاربران
                        </p>
                      </div>

                      <button
                        type="button"
                        id="btn-toggle-allow-telegram"
                        onClick={() => onUpdateSiteSettings({
                          ...siteSettings,
                          allowTelegram: !(siteSettings.allowTelegram ?? true)
                        })}
                        className={`btn-toggle-allow-telegram p-1 text-2xl transition cursor-pointer shrink-0 ${
                          (siteSettings.allowTelegram ?? true) ? 'gc-admin-toggle-on' : 'gc-admin-toggle-off'
                        }`}
                      >
                        {(siteSettings.allowTelegram ?? true) ? <ToggleRight className="w-9 h-9" /> : <ToggleLeft className="w-9 h-9" />}
                      </button>
                    </div>
                  </div>
                </div>

                {/* Filter controls */}
                <div className="gc-admin-toolbar flex flex-col sm:flex-row items-center justify-between gap-3 p-3.5 rounded-2xl">
                  <div className="flex items-center gap-1.5 w-full sm:w-auto overflow-x-auto">
                    <button
                      type="button"
                      onClick={() => setContentFilter('all')}
                      className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
                        contentFilter === 'all'
                          ? 'gc-admin-primary-btn font-bold'
                          : 'gc-admin-subtle-btn'
                      }`}
                    >
                      همه ({currentContents.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setContentFilter('active')}
                      className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
                        contentFilter === 'active'
                          ? 'gc-admin-primary-btn font-bold'
                          : 'gc-admin-subtle-btn'
                      }`}
                    >
                      فعال‌ها ({activeCount})
                    </button>
                    <button
                      type="button"
                      onClick={() => setContentFilter('pending')}
                      className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition cursor-pointer whitespace-nowrap flex items-center gap-1.5 ${
                        contentFilter === 'pending'
                          ? 'gc-admin-primary-btn font-bold'
                          : 'gc-admin-subtle-btn'
                      }`}
                    >
                      <Clock className="w-3.5 h-3.5" />
                      در انتظار تایید ({pendingCount})
                    </button>
                    <button
                      type="button"
                      onClick={() => setContentFilter('trash')}
                      className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
                        contentFilter === 'trash'
                          ? 'gc-admin-primary-btn font-bold'
                          : 'gc-admin-subtle-btn'
                      }`}
                    >
                      سطل بازیافت ({trashCount})
                    </button>

                    <button
                      type="button"
                      onClick={fetchPanelContents}
                      disabled={isRefreshingContents}
                      className="gc-admin-subtle-btn p-1.5 rounded-xl transition cursor-pointer shrink-0"
                      title="تازه‌سازی فوری لیست محتواها و سطل زباله از سرور"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${isRefreshingContents ? 'animate-spin' : ''}`} />
                    </button>
                  </div>

                  <div className="relative w-full sm:w-64">
                    <Search className="w-3.5 h-3.5 absolute right-3 top-3 gc-admin-muted" />
                    <input
                      type="text"
                      id="contentSearchInput"
                      name="contentSearch"
                      value={contentSearch}
                      onChange={(e) => setContentSearch(e.target.value)}
                      placeholder="جستجو در عنوان یا نویسنده..."
                      className="gc-admin-input w-full pr-8 pl-3 py-2 rounded-xl border text-xs focus:outline-none"
                    />
                  </div>
                </div>

                {/* Trash Quick Restore Banner */}
                {contentFilter === 'trash' && trashCount > 0 && (
                  <div className="gc-admin-notice p-3.5 rounded-2xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs">
                    <div className="flex items-center gap-2.5 gc-admin-text">
                      <Trash2 className="w-4 h-4 gc-admin-accent-text shrink-0" />
                      <span>تعداد <strong className="gc-admin-badge-accent font-mono px-2 py-0.5 rounded">{trashCount}</strong> محتوا در سطل بازیافت قرار دارد.</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        panelContents.forEach((c) => {
                          if (c.isDeleted || c.isArchived) {
                            onToggleSoftDelete(c.id, false);
                          }
                        });
                        setPanelContents((prev) =>
                          prev.map((c) => ({ ...c, isDeleted: false, isArchived: false, deletedAt: undefined }))
                        );
                      }}
                      className="gc-admin-primary-btn px-3.5 py-1.5 rounded-xl font-bold text-xs flex items-center gap-1.5 transition cursor-pointer active:scale-95 shrink-0"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      بازگردانی تمامی محتواها به فید
                    </button>
                  </div>
                )}

                {/* Contents Table / List */}
                <div className="space-y-3">
                  {filteredContents.length === 0 ? (
                    <div className="gc-admin-card text-center py-12 gc-admin-muted rounded-2xl text-xs font-medium">
                      {contentFilter === 'trash' ? 'سطل بازیافت خالی است (هیچ محتوای حذف‌شده‌ای یافت نشد).' : 'محتوایی در این بخش یافت نشد.'}
                    </div>
                  ) : (
                    filteredContents.map((item) => {
                      const itemScore = getContentScore(item);
                      const ownerLabel = item.sharedBy?.name || item.author.name;
                      return (
                      <div
                        key={item.id}
                        className={`p-4 rounded-2xl transition flex flex-col md:flex-row items-start md:items-center justify-between gap-4 ${
                          item.approvalStatus === 'pending'
                            ? 'gc-admin-card-highlight'
                            : (item.isDeleted || item.isArchived)
                            ? 'gc-admin-card-muted opacity-90'
                            : 'gc-admin-card'
                        }`}
                      >
                        <div className="flex items-start sm:items-center gap-3">
                          <img
                            src={resolveCoverImageUrl(item.thumbnail, item.platform, 'admin')}
                            alt={item.title}
                            loading="lazy"
                            decoding="async"
                            className="gc-admin-thumb w-16 h-16 rounded-xl object-cover shrink-0"
                            onError={(e) => handleImageError(e, getPlatformFallbackImage(item.platform), item.platform, item.id)}
                          />
                          <div className="space-y-1.5">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-xs sm:text-sm font-bold gc-admin-text line-clamp-1 max-w-sm sm:max-w-md">
                                {item.title}
                              </span>
                              {item.approvalStatus === 'pending' && (
                                <span className="gc-admin-badge-accent text-[10px] font-bold px-2 py-0.5 rounded-full flex items-center gap-1">
                                  <Clock className="w-3 h-3" />
                                  نیازمند بررسی و تأیید مدیر
                                </span>
                              )}
                              {(item.isDeleted || item.isArchived) && (
                                <span className="gc-admin-meta-badge text-[10px] font-bold px-2 py-0.5 rounded-full">
                                  در سطل بازیافت
                                </span>
                              )}
                              {!(item.isDeleted || item.isArchived) && item.approvalStatus !== 'pending' && (
                                <span className="gc-admin-badge-accent text-[10px] font-bold px-2 py-0.5 rounded-full">
                                  فعال در فید
                                </span>
                              )}
                              <span
                                className="gc-admin-meta-badge text-[10px] font-mono font-bold px-2 py-0.5 rounded-full dir-ltr"
                                title={`امتیاز محتوا: ${item.likesCount || 0} لایک منهای ${item.dislikesCount || 0} دیس‌لایک`}
                              >
                                امتیاز: {itemScore > 0 ? `+${itemScore}` : itemScore}
                              </span>
                            </div>

                            <div className="flex items-center gap-3 text-[11px] gc-admin-muted flex-wrap">
                              <span>مالک / منتشرکننده: <strong className="gc-admin-text">{ownerLabel}</strong></span>
                              <span>پلتفرم: <strong className="gc-admin-text">{item.platform}</strong></span>
                              <span>دسته‌بندی: <strong className="gc-admin-badge-accent px-1.5 py-0.5 rounded">{item.category}</strong></span>
                              <span>{item.publishedAt}</span>
                            </div>
                            {item.previouslyDeletedNotice && (
                              <div className="text-[11px] font-bold text-amber-600 dark:text-amber-400 flex items-center gap-1.5 pt-0.5">
                                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                                <span>
                                  {item.previouslyDeletedNotice.message}
                                  {item.previouslyDeletedNotice.deletedAt && !Number.isNaN(Date.parse(item.previouslyDeletedNotice.deletedAt))
                                    ? ` (${new Date(item.previouslyDeletedNotice.deletedAt).toLocaleDateString('fa-IR')})`
                                    : ''}
                                </span>
                              </div>
                            )}
                          </div>
                        </div>

                        {/* Action buttons */}
                        <div className="flex items-center gap-2 mr-auto md:mr-0 shrink-0 w-full sm:w-auto justify-end flex-wrap">
                          <button
                            type="button"
                            id={`btn-admin-edit-content-${item.id}`}
                            onClick={() => openAdminEditModal(item)}
                            className="btn-admin-edit-content gc-admin-subtle-btn px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition cursor-pointer"
                            title="ویرایش جزییات یا انتقال مالکیت این محتوا به کاربر دیگر"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            <span>ویرایش / مالکیت</span>
                          </button>

                          {item.approvalStatus === 'pending' && (
                            <>
                              <button
                                onClick={() => onApproveContent(item.id)}
                                className="gc-admin-primary-btn px-3.5 py-2 rounded-xl font-bold text-xs flex items-center gap-1.5 transition cursor-pointer"
                                title="تأیید و انتشار عمومی در سایت"
                              >
                                <Check className="w-4 h-4" />
                                تأیید و انتشار
                              </button>
                              <button
                                onClick={() => onRejectContent(item.id)}
                                className="gc-admin-subtle-btn px-3 py-2 rounded-xl font-bold text-xs flex items-center gap-1.5 transition cursor-pointer"
                                title="عدم تأیید محتوا"
                              >
                                <X className="w-4 h-4" />
                                رد محتوا
                              </button>
                            </>
                          )}

                          {(item.isDeleted || item.isArchived) && (
                            <>
                              <button
                                onClick={() => handleRestoreItem(item.id)}
                                className="gc-admin-primary-btn px-3.5 py-2 rounded-xl font-bold text-xs flex items-center gap-1.5 transition cursor-pointer active:scale-95"
                                title="بازگردانی به فید عمومی سایت"
                              >
                                <RotateCcw className="w-3.5 h-3.5" />
                                بازگردانی به فید
                              </button>
                              <button
                                onClick={() => handlePermDeleteItem(item.id)}
                                className="gc-admin-subtle-btn p-2 rounded-xl transition cursor-pointer active:scale-95"
                                title="حذف کامل از دیتابیس"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </>
                          )}

                          {!(item.isDeleted || item.isArchived) && item.approvalStatus !== 'pending' && (
                            <button
                              onClick={() => onToggleSoftDelete(item.id, true)}
                              className="gc-admin-subtle-btn px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer"
                              title="پنهان‌سازی از فید و انتقال به سطل بازیافت"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              انتقال به سطل بازیافت
                            </button>
                          )}

                          <a
                            href={item.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="gc-admin-subtle-btn p-2 rounded-xl transition"
                            title="مشاهده لینک اصلی"
                          >
                            <ExternalLink className="w-4 h-4" />
                          </a>
                        </div>
                      </div>
                      );
                    })
                  )}
                </div>
              </div>
            )}

            {/* 2.5. Admin Batch Source Importer Tab (3 Dedicated Sub-Pages) */}
            {activeTab === 'batch_import' && (
              <div id="admin-batch-import-panel" className="space-y-5 w-full">
                {/* 3 Sub-Pages Navigation Bar */}
                <div className="gc-admin-card p-2 rounded-2xl flex items-center gap-2 flex-wrap">
                  <button
                    type="button"
                    id="btn-batch-mode-source"
                    disabled={isFetchingBatch || isImportingBatch}
                    onClick={() => selectBatchSubPage('source')}
                    className={`flex-1 min-w-[180px] px-3.5 py-2.5 rounded-xl text-xs font-bold flex items-center justify-center gap-2 whitespace-nowrap transition cursor-pointer disabled:opacity-50 ${
                      batchImportMode === 'source' ? 'gc-admin-primary-btn' : 'gc-admin-subtle-btn'
                    }`}
                  >
                    <Globe className="w-4 h-4 shrink-0" />
                    <span>استخراج از یک منبع / کانال</span>
                  </button>
                  <button
                    type="button"
                    id="btn-batch-mode-bulk-urls"
                    disabled={isFetchingBatch || isImportingBatch}
                    onClick={() => selectBatchSubPage('bulk_urls')}
                    className={`flex-1 min-w-[180px] px-3.5 py-2.5 rounded-xl text-xs font-bold flex items-center justify-center gap-2 whitespace-nowrap transition cursor-pointer disabled:opacity-50 ${
                      batchImportMode === 'bulk_urls' ? 'gc-admin-primary-btn' : 'gc-admin-subtle-btn'
                    }`}
                  >
                    <Link2 className="w-4 h-4 shrink-0" />
                    <span>درون‌ریزی چند لینک (Bulk)</span>
                  </button>
                  <button
                    type="button"
                    id="btn-batch-mode-auto-feed"
                    disabled={isFetchingBatch || isImportingBatch}
                    onClick={() => selectBatchSubPage('auto_feed')}
                    className={`flex-1 min-w-[180px] px-3.5 py-2.5 rounded-xl text-xs font-bold flex items-center justify-center gap-2 whitespace-nowrap transition cursor-pointer disabled:opacity-50 ${
                      batchImportMode === 'auto_feed' ? 'gc-admin-primary-btn' : 'gc-admin-subtle-btn'
                    }`}
                  >
                    <Rss className="w-4 h-4 shrink-0" />
                    <span>فیدخوان خودکار</span>
                  </button>
                </div>

                {/* Sub-Page 1: Single Source / Channel Extractor */}
                {batchImportMode === 'source' && (
                  <div className="gc-admin-card p-5 rounded-2xl space-y-4">
                    <div className="flex items-center gap-3 border-b gc-admin-divider pb-3">
                      <div className="gc-admin-icon-accent p-2.5 rounded-xl shrink-0">
                        <Globe className="w-6 h-6" />
                      </div>
                      <div>
                        <h4 className="text-sm sm:text-base font-bold gc-admin-text">
                          استخراج از یک منبع / کانال
                        </h4>
                        <p className="text-xs gc-admin-muted mt-0.5">
                          وب‌سایت یا فید RSS، پیج اینستاگرام، کانال یوتیوب، کانال آپارات یا کانال تلگرام را معرفی کنید و ۱۰ مورد ۱۰ مورد به سایت اضافه نمایید.
                        </p>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
                      <div className="md:col-span-3">
                        <label className="block text-[11px] font-bold gc-admin-muted mb-1">نوع منبع</label>
                        <select
                          id="batchSourceTypeSelect"
                          value={batchSourceType}
                          onChange={(e) => setBatchSourceType(e.target.value as any)}
                          className="gc-admin-input w-full px-3 py-2.5 rounded-xl border text-xs focus:outline-none"
                        >
                          <option value="auto">تشخیص خودکار از آدرس</option>
                          <option value="website">وب‌سایت / وبلاگ / RSS</option>
                          <option value="instagram">پیج اینستاگرام</option>
                          <option value="youtube">کانال یوتیوب</option>
                          <option value="aparat">کانال آپارات</option>
                          <option value="telegram">کانال تلگرام</option>
                        </select>
                      </div>

                      <div className="md:col-span-6">
                        <label className="block text-[11px] font-bold gc-admin-muted mb-1">آدرس منبع یا آیدی کانال / پیج</label>
                        <input
                          type="text"
                          id="batchSourceUrlInput"
                          value={batchSourceUrl}
                          onChange={(e) => setBatchSourceUrl(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              handleFetchBatchPage(1);
                            }
                          }}
                          placeholder="https://t.me/channel یا youtube.com/@channel یا aparat.com/user یا آدرس سایت..."
                          className="gc-admin-input w-full px-3.5 py-2.5 rounded-xl border text-xs font-mono dir-ltr text-left focus:outline-none"
                        />
                      </div>

                      <div className="md:col-span-3 flex items-end">
                        <button
                          type="button"
                          id="btn-fetch-batch-source"
                          onClick={() => handleFetchBatchPage(1)}
                          disabled={isFetchingBatch || !batchSourceUrl.trim()}
                          className="btn-fetch-batch-source gc-admin-primary-btn w-full py-2.5 px-4 rounded-xl disabled:opacity-50 font-bold text-xs flex items-center justify-center gap-2 transition cursor-pointer"
                        >
                          <RefreshCw className={`w-4 h-4 ${isFetchingBatch ? 'animate-spin' : ''}`} />
                          <span>{isFetchingBatch ? 'در حال دریافت...' : 'دریافت لیست ۱۰ تایی'}</span>
                        </button>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                      <span className="text-[11px] gc-admin-muted">
                        تعیین کنید موارد انتخابی پس از افزودن به‌صورت تأیید شده منتشر شوند یا در صف انتظار تأیید قرار گیرند:
                      </span>
                      <div className="flex items-center gap-2 shrink-0">
                        <label htmlFor="sourceBatchApprovalSelect" className="text-[11px] font-bold gc-admin-muted whitespace-nowrap">
                          وضعیت انتشار:
                        </label>
                        <select
                          id="sourceBatchApprovalSelect"
                          value={batchApprovalStatus}
                          onChange={(e) => setBatchApprovalStatus(e.target.value as 'approved' | 'pending')}
                          className="gc-admin-input px-3 py-2 rounded-xl border text-xs font-semibold focus:outline-none"
                        >
                          <option value="approved">تأیید شده (انتشار مستقیم)</option>
                          <option value="pending">تأیید نشده (در انتظار بررسی)</option>
                        </select>
                      </div>
                    </div>

                    {batchError && (
                      <div className="gc-admin-notice p-3 rounded-xl text-xs font-bold flex items-center gap-2">
                        <AlertTriangle className="w-4 h-4 gc-admin-accent-text shrink-0" />
                        <span>{batchError}</span>
                      </div>
                    )}

                    {batchSuccessMsg && (
                      <div className="gc-admin-notice-accent p-3 rounded-xl text-xs font-bold flex items-center gap-2">
                        <CheckCircle2 className="w-4 h-4 gc-admin-accent-text shrink-0" />
                        <span>{batchSuccessMsg}</span>
                      </div>
                    )}

                    {batchPreviouslyDeletedCount > 0 && (
                      <div className="p-3 rounded-xl text-xs font-bold flex items-center gap-2 border border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300">
                        <AlertTriangle className="w-4 h-4 shrink-0" />
                        <span>
                          یادآوری: {batchPreviouslyDeletedCount} مورد از پست‌های واردشده قبلاً در سایت وجود داشته و حذف شده بود.
                        </span>
                      </div>
                    )}
                  </div>
                )}

                {/* Sub-Page 2: Bulk Mixed URLs Importer */}
                {batchImportMode === 'bulk_urls' && (
                  <div className="gc-admin-card p-5 rounded-2xl space-y-4">
                    <div className="flex items-center gap-3 border-b gc-admin-divider pb-3">
                      <div className="gc-admin-icon-accent p-2.5 rounded-xl shrink-0">
                        <Link2 className="w-6 h-6" />
                      </div>
                      <div>
                        <h4 className="text-sm sm:text-base font-bold gc-admin-text">
                          درون‌ریزی چند لینک (Bulk)
                        </h4>
                        <p className="text-xs gc-admin-muted mt-0.5">
                          چند لینک از منابع و پلتفرم‌های مختلف (یوتیوب، اینستاگرام، آپارات، تلگرام، وب‌سایت) را همزمان وارد کنید و به‌صورت گروهی به سایت اضافه نمایید.
                        </p>
                      </div>
                    </div>

                    <div className="space-y-3">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <label className="block text-[11px] font-bold gc-admin-muted">
                          لیست لینک‌ها (هر لینک در یک خط یا با فاصله — ترکیبی از یوتیوب، اینستاگرام، آپارات، تلگرام و وب‌سایت)
                        </label>
                        {bulkUrlsText.trim() && (
                          <button
                            type="button"
                            disabled={isFetchingBatch}
                            onClick={() => {
                              setBulkUrlsText('');
                              setBatchError(null);
                              setBatchSuccessMsg(null);
                            }}
                            className="text-[11px] font-bold gc-admin-muted hover:gc-admin-text cursor-pointer disabled:opacity-40"
                          >
                            پاک کردن متن
                          </button>
                        )}
                      </div>

                      <textarea
                        id="bulkUrlsTextarea"
                        rows={6}
                        value={bulkUrlsText}
                        onChange={(e) => setBulkUrlsText(e.target.value)}
                        placeholder={`https://www.youtube.com/watch?v=...\nhttps://www.instagram.com/reel/...\nhttps://www.aparat.com/v/...\nhttps://t.me/channel/123\nhttps://example.com/article-slug`}
                        className="gc-admin-input w-full px-3.5 py-3 rounded-xl border text-xs font-mono dir-ltr text-left leading-relaxed focus:outline-none resize-y"
                      />

                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="flex items-center gap-2 flex-wrap text-[11px]">
                          <span className="gc-admin-meta-badge px-2.5 py-1 rounded-lg font-bold">
                            {parsedBulkSummary.uniqueUrls.length} لینک معتبر شناسایی شد
                          </span>
                          {parsedBulkSummary.platformCounts.youtube > 0 && (
                            <span className="gc-admin-badge-accent px-2 py-0.5 rounded-full font-mono">
                              YouTube: {parsedBulkSummary.platformCounts.youtube}
                            </span>
                          )}
                          {parsedBulkSummary.platformCounts.instagram > 0 && (
                            <span className="gc-admin-badge-accent px-2 py-0.5 rounded-full font-mono">
                              Instagram: {parsedBulkSummary.platformCounts.instagram}
                            </span>
                          )}
                          {parsedBulkSummary.platformCounts.aparat > 0 && (
                            <span className="gc-admin-badge-accent px-2 py-0.5 rounded-full font-mono">
                              Aparat: {parsedBulkSummary.platformCounts.aparat}
                            </span>
                          )}
                          {parsedBulkSummary.platformCounts.telegram > 0 && (
                            <span className="gc-admin-badge-accent px-2 py-0.5 rounded-full font-mono">
                              Telegram: {parsedBulkSummary.platformCounts.telegram}
                            </span>
                          )}
                          {parsedBulkSummary.platformCounts.article > 0 && (
                            <span className="gc-admin-badge-accent px-2 py-0.5 rounded-full font-mono">
                              Web/Article: {parsedBulkSummary.platformCounts.article}
                            </span>
                          )}
                          {parsedBulkSummary.duplicateCount > 0 && (
                            <span className="gc-admin-muted">
                              ({parsedBulkSummary.duplicateCount} تکراری حذف شد)
                            </span>
                          )}
                          {parsedBulkSummary.invalidCount > 0 && (
                            <span className="gc-admin-muted">
                              ({parsedBulkSummary.invalidCount} مورد نامعتبر)
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-2 flex-wrap shrink-0">
                          <select
                            id="bulkBatchApprovalSelect"
                            aria-label="وضعیت انتشار محتواهای Bulk"
                            value={batchApprovalStatus}
                            onChange={(e) => setBatchApprovalStatus(e.target.value as 'approved' | 'pending')}
                            className="gc-admin-input px-3 py-2.5 rounded-xl border text-xs font-semibold focus:outline-none"
                            title="وضعیت انتشار محتواها"
                          >
                            <option value="approved">انتشار: تأیید شده</option>
                            <option value="pending">انتشار: تأیید نشده</option>
                          </select>

                          <button
                            type="button"
                            id="btn-fetch-bulk-urls"
                            onClick={handleFetchBulkUrls}
                            disabled={isFetchingBatch || parsedBulkSummary.uniqueUrls.length === 0}
                            className="btn-fetch-bulk-urls gc-admin-primary-btn py-2.5 px-5 rounded-xl disabled:opacity-50 font-bold text-xs flex items-center justify-center gap-2 transition cursor-pointer shrink-0"
                          >
                            <RefreshCw className={`w-4 h-4 ${isFetchingBatch ? 'animate-spin' : ''}`} />
                            <span>
                              {isFetchingBatch && bulkExtractProgress
                                ? `در حال استخراج (${bulkExtractProgress.completed} از ${bulkExtractProgress.total})...`
                                : `بررسی و استخراج ${parsedBulkSummary.uniqueUrls.length || ''} لینک`}
                            </span>
                          </button>
                        </div>
                      </div>
                    </div>

                    {batchError && (
                      <div className="gc-admin-notice p-3 rounded-xl text-xs font-bold flex items-center gap-2">
                        <AlertTriangle className="w-4 h-4 gc-admin-accent-text shrink-0" />
                        <span>{batchError}</span>
                      </div>
                    )}

                    {batchSuccessMsg && (
                      <div className="gc-admin-notice-accent p-3 rounded-xl text-xs font-bold flex items-center gap-2">
                        <CheckCircle2 className="w-4 h-4 gc-admin-accent-text shrink-0" />
                        <span>{batchSuccessMsg}</span>
                      </div>
                    )}

                    {batchPreviouslyDeletedCount > 0 && (
                      <div className="p-3 rounded-xl text-xs font-bold flex items-center gap-2 border border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300">
                        <AlertTriangle className="w-4 h-4 shrink-0" />
                        <span>
                          یادآوری: {batchPreviouslyDeletedCount} مورد از پست‌های واردشده قبلاً در سایت وجود داشته و حذف شده بود.
                        </span>
                      </div>
                    )}
                  </div>
                )}

                {/* Sub-Page 3: Auto-Feed Reader */}
                {batchImportMode === 'auto_feed' && (
                  <div className="space-y-4">
                    <div className="gc-admin-card p-5 rounded-2xl">
                      <div className="flex items-center gap-3">
                        <div className="gc-admin-icon-accent p-2.5 rounded-xl shrink-0">
                          <Rss className="w-6 h-6" />
                        </div>
                        <div>
                          <h4 className="text-sm sm:text-base font-bold gc-admin-text">
                            فیدخوان خودکار
                          </h4>
                          <p className="text-xs gc-admin-muted mt-0.5">
                            منابع دلخواه از هر پلتفرمی را ثبت کنید تا هر ۲۴ ساعت به‌صورت نوبتی بررسی شوند و پست‌های جدید آینده با وضعیت دلخواه (تأیید نشده یا تأیید شده) و رسانه کامل CDN ثبت گردند.
                          </p>
                        </div>
                      </div>
                    </div>

                    <React.Suspense
                      fallback={
                        <div className="gc-admin-card p-5 rounded-2xl text-xs gc-admin-muted">
                          در حال بارگذاری بخش فیدخوان خودکار...
                        </div>
                      }
                    >
                      <LazyAutoFeedSection
                        pendingCount={pendingCount}
                        onOpenPendingQueue={() => {
                          setActiveTab('contents');
                          setContentFilter('pending');
                        }}
                        onRefreshContents={fetchPanelContents}
                      />
                    </React.Suspense>
                  </div>
                )}

                {/* Batch Results Toolbar & List */}
                {batchImportMode !== 'auto_feed' && batchItems.length > 0 && (
                  <div className="gc-admin-card p-5 rounded-2xl space-y-4">
                    {/* Meta & Target Owner / Category Toolbar */}
                    <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-3 border-b gc-admin-divider">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-black gc-admin-text">
                          {batchImportMode === 'bulk_urls'
                            ? 'نتیجه استخراج لینک‌های گروهی (چندمنبعی)'
                            : `منبع: ${batchMeta.sourceName || batchSourceUrl}`}
                        </span>
                        {batchMeta.platform && batchImportMode === 'source' && (
                          <span className="gc-admin-badge-accent text-[10px] px-2 py-0.5 rounded-full font-mono uppercase">
                            {batchMeta.platform}
                          </span>
                        )}
                        <span className="text-[11px] gc-admin-muted font-mono">
                          {batchImportMode === 'bulk_urls'
                            ? `${batchItems.length} لینک پردازش‌شده`
                            : `صفحه ${batchPage} • ${batchItems.length} مورد بارگزاری شده${batchMeta.totalCount ? ` از ${batchMeta.totalCount}` : ''}`}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <select
                          id="batchImportOwnerSelect"
                          value={batchOwnerUid}
                          onChange={(e) => setBatchOwnerUid(e.target.value)}
                          className="gc-admin-input px-3 py-1.5 rounded-xl border text-xs"
                          title="ثبت مالکیت محتواها به نام کاربر"
                        >
                          <option value="">مالک پیش‌فرض (ادمین / منبع)</option>
                          {uniqueUsersList.map((u) => (
                            <option key={u.uid} value={u.uid}>
                              {u.displayName} (@{u.username})
                            </option>
                          ))}
                        </select>

                        <select
                          id="batchImportCategorySelect"
                          value={batchCategoryOverride}
                          onChange={(e) => setBatchCategoryOverride(e.target.value as any)}
                          className="gc-admin-input px-3 py-1.5 rounded-xl border text-xs"
                          title="تعیین دسته‌بندی موارد اضافه‌شده"
                        >
                          <option value="auto">دسته‌بندی خودکار</option>
                          {SITE_CATEGORIES.filter((c) => c.id !== 'all').map((cat) => (
                            <option key={cat.id} value={cat.id}>
                              {cat.label}
                            </option>
                          ))}
                        </select>

                        <select
                          id="batchImportApprovalSelect"
                          value={batchApprovalStatus}
                          onChange={(e) => setBatchApprovalStatus(e.target.value as 'approved' | 'pending')}
                          className="gc-admin-input px-3 py-1.5 rounded-xl border text-xs font-semibold"
                          title="تعیین وضعیت انتشار محتواها"
                        >
                          <option value="approved">انتشار: تأیید شده</option>
                          <option value="pending">انتشار: تأیید نشده</option>
                        </select>

                        <button
                          type="button"
                          id="btn-batch-select-all"
                          onClick={() =>
                            handleSelectAllNewBatch(
                              batchSelectedUrls.size < batchItems.filter((it) => !it.alreadyExists && !it.extractFailed).length
                            )
                          }
                          className="btn-batch-select-all gc-admin-subtle-btn px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer"
                        >
                          {batchSelectedUrls.size > 0 ? 'لغو انتخاب همه' : 'انتخاب همه موارد جدید'}
                        </button>

                        <button
                          type="button"
                          id="btn-batch-import-selected"
                          onClick={handleRunBatchImport}
                          disabled={isImportingBatch || batchSelectedUrls.size === 0}
                          className="btn-batch-import-selected gc-admin-primary-btn px-4 py-1.5 rounded-xl disabled:opacity-50 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                        >
                          <FilePlus2 className="w-4 h-4" />
                          <span>
                            {isImportingBatch
                              ? 'در حال افزودن...'
                              : `افزودن ${batchSelectedUrls.size} مورد انتخاب‌شده به سایت`}
                          </span>
                        </button>
                      </div>
                    </div>

                    {/* 10-Item Checklist */}
                    <div className="space-y-2.5">
                      {batchItems.map((it, idx) => {
                        const checked = batchSelectedUrls.has(it.url);
                        return (
                          <div
                            key={`${it.url}-${idx}`}
                            onClick={() => !it.alreadyExists && handleToggleBatchItem(it.url)}
                            className={`p-3 rounded-xl transition flex flex-col gap-2.5 ${
                              it.alreadyExists
                                ? 'gc-admin-card-muted opacity-65'
                                : checked
                                  ? 'gc-admin-card-highlight cursor-pointer'
                                  : 'gc-admin-inset gc-admin-card-interactive cursor-pointer'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-3">
                              <div className="flex items-center gap-3 min-w-0 flex-1">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  disabled={Boolean(it.alreadyExists)}
                                  onChange={() => handleToggleBatchItem(it.url)}
                                  onClick={(e) => e.stopPropagation()}
                                  className="w-4 h-4 rounded accent-[#0077d9] cursor-pointer shrink-0"
                                />
                                <img
                                  src={resolveCoverImageUrl(it.thumbnail, it.platform || batchMeta.platform || 'article', 'card')}
                                  alt={it.title}
                                  loading="lazy"
                                  decoding="async"
                                  className="gc-admin-thumb w-40 sm:w-64 aspect-video rounded-xl object-cover shrink-0"
                                  onError={(e) =>
                                    handleImageError(
                                      e,
                                      getPlatformFallbackImage(it.platform || batchMeta.platform || 'article', it.url),
                                      it.platform || batchMeta.platform || 'article'
                                    )
                                  }
                                />
                                <div className="min-w-0 flex-1 space-y-1">
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <span className="text-xs font-bold gc-admin-text line-clamp-1">{it.title}</span>
                                    {it.platform && (
                                      <span className="gc-admin-badge-accent text-[10px] px-2 py-0.5 rounded-full font-mono uppercase">
                                        {it.platform}
                                      </span>
                                    )}
                                    {it.sourceName && batchImportMode === 'bulk_urls' && (
                                      <span className="gc-admin-meta-badge text-[10px] font-bold px-2 py-0.5 rounded-full">
                                        {it.sourceName}
                                      </span>
                                    )}
                                    {it.alreadyExists && (
                                      <span className="gc-admin-meta-badge text-[10px] font-bold px-2 py-0.5 rounded-full">
                                        قبلاً در سایت ثبت شده
                                      </span>
                                    )}
                                    {it.extractFailed && (
                                      <span className="gc-admin-notice text-[10px] font-bold px-2 py-0.5 rounded-full">
                                        خطا در استخراج
                                      </span>
                                    )}
                                    {!it.extractFailed && it.partialFallback && (
                                      <span className="gc-admin-meta-badge text-[10px] font-bold px-2 py-0.5 rounded-full">
                                        پیش‌فرض جایگزین
                                      </span>
                                    )}
                                  </div>
                                  {it.extractError && (
                                    <p className="text-[11px] gc-admin-accent-text line-clamp-1">{it.extractError}</p>
                                  )}
                                  {it.platform !== 'instagram' && it.platform !== 'youtube' && it.description && (
                                    <p className="text-[11px] gc-admin-muted line-clamp-1">{it.description}</p>
                                  )}
                                  <div className="flex items-center gap-3 text-[10px] gc-admin-muted font-mono">
                                    <span>{it.publishedAt || 'جدید'}</span>
                                    {it.readingOrWatchTime && <span>• {it.readingOrWatchTime}</span>}
                                    <span className="truncate max-w-xs dir-ltr">{it.url}</span>
                                  </div>
                                </div>
                              </div>

                              <a
                                href={it.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={(e) => e.stopPropagation()}
                                className="gc-admin-subtle-btn p-2 rounded-lg shrink-0"
                                title="باز کردن در منبع"
                              >
                                <ExternalLink className="w-4 h-4" />
                              </a>
                            </div>

                            {(it.platform === 'instagram' || it.platform === 'youtube') && (() => {
                              const rawCaption = String(it.description || '').trim();
                              const isPlaceholderCaption =
                                !rawCaption ||
                                rawCaption.startsWith('ویدیوی منتشر شده در کانال یوتیوب') ||
                                rawCaption.startsWith('ویدیوی یوتیوب از');
                              const captionText = isPlaceholderCaption ? '' : rawCaption;
                              const isExpanded = expandedBatchCaptions.has(it.url);
                              const isLongCaption = captionText.length > 220 || captionText.split('\n').length > 3;

                              return (
                                <div
                                  onClick={(e) => e.stopPropagation()}
                                  className="pt-2.5 border-t gc-admin-divider space-y-1.5"
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="text-[10px] font-bold gc-admin-muted">
                                      {it.platform === 'instagram' ? 'کپشن اینستاگرام:' : 'کپشن یوتیوب:'}
                                    </span>
                                    {isLongCaption && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setExpandedBatchCaptions((prev) => {
                                            const next = new Set(prev);
                                            if (next.has(it.url)) next.delete(it.url);
                                            else next.add(it.url);
                                            return next;
                                          })
                                        }
                                        className="text-[10px] font-bold gc-admin-accent-text hover:underline cursor-pointer"
                                      >
                                        {isExpanded ? 'نمایش خلاصه' : 'مشاهده کامل کپشن'}
                                      </button>
                                    )}
                                  </div>
                                  {captionText ? (
                                    <p
                                      dir="auto"
                                      className={`text-xs gc-admin-text leading-relaxed whitespace-pre-line break-words ${
                                        isExpanded ? '' : 'line-clamp-3'
                                      }`}
                                    >
                                      {captionText}
                                    </p>
                                  ) : (
                                    <p className="text-[11px] gc-admin-muted italic">
                                      این محتوا در منبع بدون متن کپشن منتشر شده است.
                                    </p>
                                  )}
                                </div>
                              );
                            })()}
                          </div>
                        );
                      })}
                    </div>

                    {/* 10-per-page Pagination Controls (only for single-source feed mode) */}
                    {batchImportMode === 'source' && (
                      <div className="pt-3 border-t gc-admin-divider flex items-center justify-between gap-3">
                        <button
                          type="button"
                          id="btn-batch-prev-page"
                          disabled={isFetchingBatch || batchPage <= 1}
                          onClick={() => handleFetchBatchPage(Math.max(1, batchPage - 1))}
                          className="btn-batch-prev-page gc-admin-subtle-btn px-4 py-2 rounded-xl disabled:opacity-40 text-xs font-bold flex items-center gap-1.5 transition cursor-pointer"
                        >
                          <ChevronRight className="w-4 h-4" />
                          <span>صفحه قبلی</span>
                        </button>

                        <span className="text-xs font-bold gc-admin-muted">
                          صفحه <span className="font-mono gc-admin-text px-1.5">{batchPage}</span> (لیست ۱۰ تایی)
                        </span>

                        <button
                          type="button"
                          id="btn-batch-next-page"
                          disabled={isFetchingBatch || !batchMeta.hasMore}
                          onClick={() => handleFetchBatchPage(batchPage + 1)}
                          className="btn-batch-next-page gc-admin-primary-btn px-4 py-2 rounded-xl disabled:opacity-40 text-xs font-bold flex items-center gap-1.5 transition cursor-pointer"
                        >
                          <span>{isFetchingBatch ? 'در حال بارگذاری...' : 'صفحه بعدی (۱۰ مورد بعدی)'}</span>
                          <ChevronLeft className="w-4 h-4" />
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* 3. User Management & Direct Publishing Tab */}
            {activeTab === 'users' && (
              <div className="space-y-5">
                {/* User Management Sub-Pages Switcher */}
                <div className="gc-admin-card p-2 rounded-2xl flex items-center gap-2 flex-wrap">
                  <button
                    type="button"
                    id="btn-users-subpage-list"
                    onClick={() => selectUsersSubPage('list')}
                    className={`flex-1 min-w-[200px] px-3.5 py-2.5 rounded-xl text-xs font-bold flex items-center justify-center gap-2 whitespace-nowrap transition cursor-pointer ${
                      usersSubPage === 'list' ? 'gc-admin-primary-btn' : 'gc-admin-subtle-btn'
                    }`}
                  >
                    <Users className="w-4 h-4 shrink-0" />
                    <span>لیست کاربران و انتشار مستقیم</span>
                  </button>
                  <button
                    type="button"
                    id="btn-users-subpage-groups"
                    onClick={() => selectUsersSubPage('groups')}
                    className={`flex-1 min-w-[200px] px-3.5 py-2.5 rounded-xl text-xs font-bold flex items-center justify-center gap-2 whitespace-nowrap transition cursor-pointer ${
                      usersSubPage === 'groups' ? 'gc-admin-primary-btn' : 'gc-admin-subtle-btn'
                    }`}
                  >
                    <ShieldCheck className="w-4 h-4 shrink-0" />
                    <span>گروه‌بندی و مدیریت دسترسی کاربران</span>
                  </button>
                </div>

                {usersSubPage === 'list' && (
                  <div className="space-y-5">
                    <div className="gc-admin-toolbar flex flex-col sm:flex-row items-center justify-between gap-3 p-3.5 rounded-2xl">
                  <div className="flex items-center gap-1.5 w-full sm:w-auto overflow-x-auto">
                    <button
                      onClick={() => setUserFilter('all')}
                      className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
                        userFilter === 'all'
                          ? 'gc-admin-primary-btn font-bold'
                          : 'gc-admin-subtle-btn'
                      }`}
                    >
                      همه کاربران ({usersList.length})
                    </button>
                    <button
                      onClick={() => setUserFilter('auto_approved')}
                      className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition cursor-pointer whitespace-nowrap flex items-center gap-1.5 ${
                        userFilter === 'auto_approved'
                          ? 'gc-admin-primary-btn font-bold'
                          : 'gc-admin-subtle-btn'
                      }`}
                    >
                      <UserCheck className="w-3.5 h-3.5" />
                      انتشار مستقیم ({autoApprovedUsersCount})
                    </button>
                    <button
                      onClick={() => setUserFilter('need_approval')}
                      className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
                        userFilter === 'need_approval'
                          ? 'gc-admin-primary-btn font-bold'
                          : 'gc-admin-subtle-btn'
                      }`}
                    >
                      نیازمند تایید ({needApprovalUsersCount})
                    </button>
                    <button
                      onClick={() => setUserFilter('admins')}
                      className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
                        userFilter === 'admins'
                          ? 'gc-admin-primary-btn font-bold'
                          : 'gc-admin-subtle-btn'
                      }`}
                    >
                      مدیران سیستم ({usersList.filter((u) => u.isAdmin).length})
                    </button>
                  </div>

                  <div className="relative w-full sm:w-64">
                    <Search className="w-3.5 h-3.5 absolute right-3 top-3 gc-admin-muted" />
                    <input
                      type="text"
                      id="userSearchInput"
                      name="userSearch"
                      value={userSearch}
                      onChange={(e) => setUserSearch(e.target.value)}
                      placeholder="جستجو بر اساس نام، نام کاربری یا ایمیل..."
                      className="gc-admin-input w-full pr-8 pl-3 py-2 rounded-xl border text-xs focus:outline-none"
                    />
                  </div>
                </div>

                <div className="gc-admin-notice p-3.5 rounded-2xl flex items-center gap-3 text-xs">
                  <Sparkles className="w-4 h-4 gc-admin-accent-text shrink-0" />
                  <span className="gc-admin-muted">
                    <strong className="gc-admin-text">نکته مهم:</strong> کاربرانی که سوییچ <em>«انتشار مستقیم (بدون تایید)»</em> برای آن‌ها فعال باشد، محتوای اشتراک‌گذاری‌شده‌شان بلافاصله و بدون نیاز به تایید ادمین روی سایت قرار می‌گیرد.
                  </span>
                </div>

                <div className="space-y-3">
                  {filteredUsers.length === 0 ? (
                    <div className="gc-admin-card text-center py-12 gc-admin-muted rounded-2xl text-xs font-medium">
                      هیچ کاربری با این مشخصات یافت نشد.
                    </div>
                  ) : (
                    filteredUsers.map((u) => {
                      const isDirectPublishing = Boolean(u.autoApproveContent || u.isAdmin);
                      const userRep = getUserReputationStats(currentContents, u);
                      return (
                        <div
                          key={u.uid}
                          className="gc-admin-card p-4 rounded-2xl transition flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4"
                        >
                          <div className="flex items-center gap-3.5">
                            <img
                              src={resolveCoverImageUrl(u.photoURL, 'avatar', 'admin')}
                              alt={u.displayName}
                              loading="lazy"
                              decoding="async"
                              className="gc-admin-thumb w-12 h-12 rounded-2xl object-cover shrink-0"
                              onError={(e) => handleImageError(e, getPlatformFallbackImage('avatar'), 'avatar')}
                            />
                            <div className="space-y-1">
                              <div className="flex items-center gap-2 flex-wrap">
                                <h5 className="text-sm font-bold gc-admin-text">
                                  {u.displayName}
                                </h5>
                                <span className="gc-admin-badge-accent text-[11px] font-mono px-2 py-0.5 rounded-md dir-ltr font-bold">
                                  @{u.username}
                                </span>
                                {u.isAdmin && (
                                  <span className="gc-admin-badge-accent text-[10px] font-bold px-2.5 py-0.5 rounded-full flex items-center gap-1">
                                    <Crown className="w-3 h-3" />
                                    مدیر ارشد
                                  </span>
                                )}
                                <span
                                  className="gc-admin-meta-badge text-[10px] font-mono font-bold px-2.5 py-0.5 rounded-full flex items-center gap-1 dir-ltr"
                                  title={`امتیاز کل کاربر از ${userRep.totalContents} محتوای فعال (${userRep.totalLikes} لایک منهای ${userRep.totalDislikes} دیس‌لایک)`}
                                >
                                  <Award className="w-3 h-3 gc-admin-accent-text" />
                                  {userRep.netScore > 0 ? `+${userRep.netScore}` : userRep.netScore}
                                </span>
                                <span className="gc-admin-meta-badge text-[10px] px-2 py-0.5 rounded-md">
                                  {userRep.totalContents} محتوا
                                </span>
                              </div>

                              <div className="flex items-center gap-3 text-xs gc-admin-muted flex-wrap">
                                <span className="font-mono dir-ltr">{u.email}</span>
                                <span>• عضویت: {u.joinedAt || 'عضو جدید'}</span>
                                {u.role && <span className="gc-admin-text">({u.role})</span>}
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-3 mr-auto sm:mr-0 w-full sm:w-auto justify-between sm:justify-end border-t sm:border-t-0 pt-2 sm:pt-0 gc-admin-divider">
                            <div className="text-right">
                              <span className="text-[11px] block font-bold gc-admin-text">
                                وضعیت تایید محتوا:
                              </span>
                              <span className={`text-[10px] font-bold px-2 py-0.5 rounded-md inline-block ${
                                isDirectPublishing ? 'gc-admin-badge-accent' : 'gc-admin-meta-badge'
                              }`}>
                                {isDirectPublishing ? '✓ انتشار مستقیم و آزاد' : '⏳ نیازمند بررسی ادمین'}
                              </span>
                            </div>

                            <button
                              type="button"
                              onClick={() => {
                                onUpdateUserPermissions(u.uid, {
                                  autoApproveContent: !u.autoApproveContent
                                });
                              }}
                              className={`px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition active:scale-95 cursor-pointer ${
                                u.autoApproveContent
                                  ? 'gc-admin-primary-btn'
                                  : 'gc-admin-subtle-btn'
                              }`}
                              title={
                                u.autoApproveContent
                                  ? 'کلیک کنید تا تایید محتوا برای این کاربر الزامی شود'
                                  : 'کلیک کنید تا این کاربر بدون تایید محتوا را منتشر کند'
                              }
                            >
                              {u.autoApproveContent ? (
                                <>
                                  <CheckCircle2 className="w-4 h-4" />
                                  <span>بدون نیاز به تایید</span>
                                </>
                              ) : (
                                <>
                                  <Clock className="w-4 h-4" />
                                  <span>نیازمند تایید</span>
                                </>
                              )}
                            </button>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
                  </div>
                )}

                {usersSubPage === 'groups' && (
                  <AdminUserGroupsTab
                    siteSettings={siteSettings}
                    onUpdateSiteSettings={onUpdateSiteSettings}
                    usersList={uniqueUsersList}
                  />
                )}
              </div>
            )}

            {/* 4. Database & Backups Tab */}
            {activeTab === 'database' && (
              <div className="space-y-6 w-full">
                <div className="gc-admin-card p-5 rounded-2xl space-y-4">
                  <div className="flex items-center gap-3 border-b gc-admin-divider pb-3">
                    <div className="gc-admin-icon-accent p-2.5 rounded-xl shrink-0">
                      <Database className="w-6 h-6" />
                    </div>
                    <div>
                      <h4 className="text-sm sm:text-base font-bold gc-admin-text flex items-center gap-2 flex-wrap">
                        وضعیت پایداری دیتابیس و همگام‌سازی دوگانه
                        <span className="gc-admin-badge-accent text-[10px] px-2 py-0.5 rounded-full font-bold">JSON + Firestore</span>
                      </h4>
                      <p className="text-xs gc-admin-muted">ذخیره‌سازی هم‌زمان داده‌ها روی دیسک سرور و لایه ابری</p>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
                    <div className="gc-admin-inset p-3.5 rounded-xl">
                      <span className="text-[11px] gc-admin-muted block mb-1">حجم دیتابیس</span>
                      <span className="text-lg font-mono font-bold gc-admin-text">{dbStats?.fileSizeFormatted || '...'}</span>
                    </div>
                    <div className="gc-admin-inset p-3.5 rounded-xl">
                      <span className="text-[11px] gc-admin-muted block mb-1">کل پست‌ها</span>
                      <span className="text-xl font-mono font-bold gc-admin-text">{dbStats?.contentsCount ?? contents.length}</span>
                    </div>
                    <div className="gc-admin-inset p-3.5 rounded-xl">
                      <span className="text-[11px] gc-admin-muted block mb-1">بک‌آپ‌های محلی</span>
                      <span className="text-xl font-mono font-bold gc-admin-accent-text">{dbStats?.backupFilesCount ?? 0}</span>
                    </div>
                    <div className="gc-admin-inset p-3.5 rounded-xl">
                      <span className="text-[11px] gc-admin-muted block mb-1">حفاظت بازیابی</span>
                      <span className="text-xs font-bold gc-admin-accent-text block mt-1">✓ فعال</span>
                    </div>
                  </div>
                </div>

                {/* PostgreSQL Migration Card */}
                <div className="gc-admin-card p-5 rounded-2xl space-y-4">
                  <div className="flex items-center justify-between border-b gc-admin-divider pb-3">
                    <div className="flex items-center gap-3">
                      <div className="gc-admin-icon-surface p-2.5 rounded-xl shrink-0">
                        <Database className="w-6 h-6" />
                      </div>
                      <div>
                        <h4 className="text-sm sm:text-base font-bold gc-admin-text flex items-center gap-2 flex-wrap">
                          پایگاه داده PostgreSQL
                          <span className={`text-[10px] px-2 py-0.5 rounded-full font-bold ${
                            diagnosticReport?.postgres?.connected ? 'gc-admin-badge-accent' : 'gc-admin-meta-badge'
                          }`}>
                            {diagnosticReport?.postgres?.connected ? 'PostgreSQL فعال' : 'حالت JSON Store'}
                          </span>
                        </h4>
                        <p className="text-xs gc-admin-muted">همگام‌سازی و انتقال به ساختار رابطه‌ای سرور</p>
                      </div>
                    </div>
                  </div>

                  <div className="gc-admin-inset p-4 rounded-xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                    <div className="space-y-1">
                      <span className="text-xs font-bold gc-admin-text block">
                        {diagnosticReport?.postgres?.connected ? '✓ متصل به PostgreSQL' : 'آماده اتصال به DATABASE_URL'}
                      </span>
                      <p className="text-[11px] gc-admin-muted">
                        {diagnosticReport?.postgres?.connected
                          ? `پینگ: ${diagnosticReport.postgres.pingMs}ms`
                          : 'داده‌ها در حال حاضر از JSON Store و Cloud تامین می‌شوند.'}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={handleMigrateToPostgres}
                      disabled={isMigratingPostgres}
                      className="gc-admin-primary-btn px-4 py-2 rounded-xl font-bold text-xs flex items-center gap-2 transition cursor-pointer active:scale-95 shrink-0"
                    >
                      <RefreshCw className={`w-4 h-4 ${isMigratingPostgres ? 'animate-spin' : ''}`} />
                      {isMigratingPostgres ? 'در حال همگام‌سازی...' : 'مهاجرت به PostgreSQL'}
                    </button>
                  </div>

                  {postgresMigrationMessage && (
                    <div className={`p-3 rounded-xl text-xs font-bold ${
                      postgresMigrationMessage.success ? 'gc-admin-notice-accent' : 'gc-admin-notice'
                    }`}>
                      {postgresMigrationMessage.text}
                    </div>
                  )}
                </div>

                {/* Google Drive Backup Card */}
                <div className="gc-admin-card p-5 rounded-2xl space-y-4">
                  <div className="flex items-center justify-between border-b gc-admin-divider pb-3">
                    <div className="flex items-center gap-3">
                      <div className="gc-admin-icon-surface p-2.5 rounded-xl shrink-0">
                        <Cloud className="w-6 h-6" />
                      </div>
                      <div>
                        <h4 className="text-sm sm:text-base font-bold gc-admin-text">
                          پشتیبان‌گیری خودکار Google Drive
                        </h4>
                        <p className="text-xs gc-admin-muted">ارسال فایل‌های اسنپ‌شات دیتابیس به درایو ادمین</p>
                      </div>
                    </div>
                  </div>

                  <div className="gc-admin-inset p-4 rounded-xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                    <div className="space-y-1">
                      <span className="text-xs font-bold gc-admin-text block">
                        {driveUser ? `متصل به ${driveUser.email}` : 'عدم اتصال به گوگل درایو'}
                      </span>
                      <p className="text-[11px] gc-admin-muted">
                        {lastDriveUploadTime ? `آخرین آپلود: ${lastDriveUploadTime}` : 'آماده اتصال'}
                      </p>
                    </div>

                    {!driveUser ? (
                      <button
                        type="button"
                        onClick={handleConnectDrive}
                        disabled={isConnectingDrive}
                        className="gc-admin-primary-btn px-4 py-2 rounded-xl font-bold text-xs flex items-center gap-2 transition cursor-pointer active:scale-95 shrink-0"
                      >
                        <Cloud className="w-4 h-4" />
                        اتصال به Google Drive
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={handleUploadDriveNow}
                        disabled={isUploadingDrive}
                        className="gc-admin-primary-btn px-4 py-2 rounded-xl font-bold text-xs flex items-center gap-2 transition cursor-pointer active:scale-95 shrink-0"
                      >
                        <CloudUpload className="w-4 h-4" />
                        ارسال آنی به درایو
                      </button>
                    )}
                  </div>

                  {driveSyncMessage && (
                    <div className={`p-3 rounded-xl text-xs font-bold ${
                      driveSyncMessage.success ? 'gc-admin-notice-accent' : 'gc-admin-notice'
                    }`}>
                      {driveSyncMessage.text}
                    </div>
                  )}
                </div>

                {/* Import & Export Backups */}
                <div className="gc-admin-card p-5 rounded-2xl space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="gc-admin-inset p-4 rounded-xl space-y-3 flex flex-col justify-between">
                      <div>
                        <h5 className="text-xs font-bold gc-admin-text flex items-center gap-1.5 mb-1">
                          <Download className="w-4 h-4 gc-admin-accent-text" />
                          دانلود نسخه کامل دیتابیس
                        </h5>
                        <p className="text-[11px] gc-admin-muted">فایل جامع JSON کلیه محتواها و کاربران</p>
                      </div>
                      <button
                        type="button"
                        onClick={handleExportBackup}
                        disabled={isExportingDb}
                        className="gc-admin-primary-btn px-4 py-2 rounded-xl font-bold text-xs flex items-center justify-center gap-2 transition cursor-pointer active:scale-95 w-full"
                      >
                        <Download className="w-4 h-4" />
                        دانلود JSON
                      </button>
                    </div>

                    <div className="gc-admin-inset p-4 rounded-xl space-y-3 flex flex-col justify-between">
                      <div>
                        <h5 className="text-xs font-bold gc-admin-text flex items-center gap-1.5 mb-1">
                          <Upload className="w-4 h-4 gc-admin-accent-text" />
                          بازیابی از فایل پشتیبان
                        </h5>
                        <p className="text-[11px] gc-admin-muted">آپلود فایل JSON قبلی جهت بازسازی سریع</p>
                      </div>
                      <div>
                        <input
                          type="file"
                          id="backupFileInput"
                          accept=".json,application/json"
                          onChange={handleImportFileChange}
                          disabled={isImportingDb}
                          className="hidden"
                        />
                        <label
                          htmlFor="backupFileInput"
                          className="gc-admin-subtle-btn px-4 py-2 rounded-xl font-bold text-xs flex items-center justify-center gap-2 transition cursor-pointer active:scale-95 w-full btn-restore-json-backup"
                        >
                          <Upload className="w-4 h-4" />
                          انتخاب و آپلود JSON
                        </label>
                      </div>
                    </div>
                  </div>

                  {importMessage && (
                    <div className={`p-3 rounded-xl text-xs font-bold ${
                      importMessage.success ? 'gc-admin-notice-accent' : 'gc-admin-notice'
                    }`}>
                      {importMessage.text}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* 5. Diagnostic Tab */}
            {activeTab === 'diagnostic' && (
              <div className="space-y-6 w-full">
                <div className="gc-admin-card p-5 rounded-2xl space-y-4">
                  <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 border-b gc-admin-divider pb-3">
                    <div className="flex items-center gap-3">
                      <div className="gc-admin-icon-accent p-2.5 rounded-xl shrink-0">
                        <ShieldCheck className="w-6 h-6" />
                      </div>
                      <div>
                        <h4 className="text-base font-bold gc-admin-text flex items-center gap-2">
                          پایش خودکار سلامت سرور و سیستم
                        </h4>
                        <p className="text-xs gc-admin-muted">بررسی سلامت دیتابیس، کش، CDN و سطل زباله</p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={handleRunFullSystemCheck}
                      disabled={isCheckingDiagnostic}
                      className="gc-admin-primary-btn px-4 py-2 rounded-xl font-bold text-xs flex items-center gap-2 transition cursor-pointer active:scale-95 shrink-0"
                    >
                      <RefreshCw className={`w-4 h-4 ${isCheckingDiagnostic ? 'animate-spin' : ''}`} />
                      اجرای چک‌آپ کامل
                    </button>
                  </div>

                  {fullDiagReport && (
                    <div className="gc-admin-inset p-4 rounded-xl space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-bold gc-admin-text">امتیاز سلامت سیستم:</span>
                        <span className="text-xl font-bold font-mono gc-admin-accent-text">
                          {fullDiagReport.healthScore ?? 100}%
                        </span>
                      </div>
                    </div>
                  )}
                </div>

                {/* Failed Downloads Report & Batch Retry Card */}
                <div id="failed-downloads-report-card" className="gc-admin-card p-5 rounded-2xl space-y-4">
                  <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 border-b gc-admin-divider pb-3">
                    <div className="flex items-center gap-3">
                      <div className="gc-admin-icon-accent p-2.5 rounded-xl shrink-0">
                        <AlertTriangle className="w-6 h-6" />
                      </div>
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <h4 className="text-base font-bold gc-admin-text">
                            گزارش دانلودهای ناموفق و تلاش مجدد
                          </h4>
                          <span className="gc-badge-danger px-2 py-0.5 rounded-md text-[10px] font-bold tabular-nums">
                            {failedDownloadsSummary.failedCount} ناموفق
                          </span>
                          {failedDownloadsSummary.resolvedCount > 0 && (
                            <span className="gc-badge-success px-2 py-0.5 rounded-md text-[10px] font-bold tabular-nums">
                              {failedDownloadsSummary.resolvedCount} برطرف‌شده
                            </span>
                          )}
                        </div>
                        <p className="text-xs gc-admin-muted mt-0.5">
                          نمایش لینک دانلود ناموفق، دلیل خطا و API استفاده‌شده به همراه تلاش مجدد تکی و دسته‌ای
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      id="btn-retry-all-failed-downloads"
                      onClick={handleRetryAllFailed}
                      disabled={isRetryingAllFailed || failedDownloadsSummary.failedCount === 0}
                      className="gc-admin-primary-btn px-4 py-2 rounded-xl font-bold text-xs flex items-center gap-2 transition cursor-pointer active:scale-95 disabled:opacity-40 shrink-0"
                    >
                      <RotateCcw className={`w-4 h-4 ${isRetryingAllFailed ? 'animate-spin' : ''}`} />
                      {isRetryingAllFailed
                        ? 'در حال تلاش مجدد دسته‌ای...'
                        : `تلاش مجدد دسته‌ای همه موارد (${failedDownloadsSummary.failedCount})`}
                    </button>
                  </div>

                  {/* Filter & Toolbar */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {(() => {
                        const instagramCount = failedDownloads.filter(
                          (item) => item.platform === 'instagram' || /instagram\.com/i.test(item.url || '')
                        ).length;
                        return (
                          [
                            { id: 'all', label: `همه (${failedDownloadsSummary.total})` },
                            { id: 'failed', label: `ناموفق (${failedDownloadsSummary.failedCount})` },
                            { id: 'resolved', label: `برطرف‌شده (${failedDownloadsSummary.resolvedCount})` },
                            { id: 'instagram', label: `محتواهای اینستاگرام (${instagramCount})` }
                          ] as const
                        ).map((tab) => (
                          <button
                            key={tab.id}
                            id={`btn-failed-filter-${tab.id}`}
                            type="button"
                            onClick={() => setFailedDownloadsFilter(tab.id)}
                            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                              failedDownloadsFilter === tab.id ? 'gc-admin-primary-btn' : 'gc-admin-subtle-btn'
                            }`}
                          >
                            {tab.label}
                          </button>
                        ));
                      })()}
                    </div>

                    <div className="flex items-center gap-2 flex-wrap">
                      <button
                        type="button"
                        onClick={() => fetchFailedDownloads()}
                        disabled={isLoadingFailedDownloads}
                        className="gc-admin-subtle-btn px-2.5 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${isLoadingFailedDownloads ? 'animate-spin' : ''}`} />
                        بروزرسانی
                      </button>

                      {failedDownloadsSummary.resolvedCount > 0 && (
                        <button
                          type="button"
                          onClick={() => handleClearFailedDownloads('resolved')}
                          className="gc-admin-subtle-btn px-2.5 py-1.5 rounded-xl text-xs font-semibold cursor-pointer"
                        >
                          پاکسازی برطرف‌شده‌ها
                        </button>
                      )}

                      {failedDownloadsSummary.total > 0 && (
                        <button
                          type="button"
                          onClick={() => handleClearFailedDownloads('all')}
                          className="gc-admin-subtle-btn px-2.5 py-1.5 rounded-xl text-xs font-semibold cursor-pointer"
                        >
                          پاکسازی همه
                        </button>
                      )}
                    </div>
                  </div>

                  {failedRetryNotice && (
                    <div
                      className={`p-3 rounded-xl text-xs font-bold flex items-center gap-2 ${
                        failedRetryNotice.success ? 'gc-admin-notice-accent' : 'gc-admin-notice'
                      }`}
                    >
                      {failedRetryNotice.success ? (
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                      ) : (
                        <AlertTriangle className="w-4 h-4 shrink-0" />
                      )}
                      <span>{failedRetryNotice.text}</span>
                    </div>
                  )}

                  {/* Failed Downloads List */}
                  {(() => {
                    const visibleFailedList = failedDownloads.filter((item) => {
                      if (failedDownloadsFilter === 'instagram') {
                        return item.platform === 'instagram' || /instagram\.com/i.test(item.url || '');
                      }
                      return failedDownloadsFilter === 'all' ? true : item.status === failedDownloadsFilter;
                    });

                    if (isLoadingFailedDownloads && failedDownloads.length === 0) {
                      return (
                        <div className="gc-admin-inset p-6 rounded-xl text-center text-xs gc-admin-muted">
                          در حال بارگذاری گزارش دانلودهای ناموفق...
                        </div>
                      );
                    }

                    if (visibleFailedList.length === 0) {
                      return (
                        <div className="gc-admin-inset p-6 rounded-xl text-center space-y-1.5">
                          <CheckCircle2 className="w-6 h-6 mx-auto gc-admin-accent-text opacity-80" />
                          <p className="text-xs font-bold gc-admin-text">
                            {failedDownloadsFilter === 'failed'
                              ? 'هیچ دانلود ناموفقی در صف وجود ندارد.'
                              : failedDownloadsFilter === 'resolved'
                                ? 'هنوز مورد برطرف‌شده‌ای ثبت نشده است.'
                                : failedDownloadsFilter === 'instagram'
                                  ? 'هیچ گزارش دانلود ناموفقی برای محتواهای اینستاگرام ثبت نشده است.'
                                  : 'تاکنون هیچ دانلود ناموفقی ثبت نشده است.'}
                          </p>
                          <p className="text-[11px] gc-admin-muted">
                            هر لینک یا محتوایی که حین دریافت با خطا مواجه شود، به صورت خودکار با دلیل و API استفاده‌شده در اینجا گزارش می‌شود.
                          </p>
                        </div>
                      );
                    }

                    return (
                      <div className="space-y-3 max-h-[520px] overflow-y-auto pr-0.5">
                        {visibleFailedList.map((entry) => {
                          const isRowRetrying = Boolean(retryingFailedIds[entry.id]);
                          const isResolved = entry.status === 'resolved';
                          const platformLabelMap: Record<string, string> = {
                            instagram: 'اینستاگرام',
                            youtube: 'یوتیوب',
                            telegram: 'تلگرام',
                            aparat: 'آپارات',
                            article: 'مقاله / وب'
                          };

                          return (
                            <div
                              key={entry.id}
                              className="gc-admin-inset p-3.5 rounded-xl space-y-2.5 border gc-admin-divider"
                            >
                              {/* Top Status + Actions Row */}
                              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="gc-admin-meta-badge px-2 py-0.5 rounded-md text-[10px] font-bold">
                                    {platformLabelMap[entry.platform] || entry.platform}
                                  </span>

                                  {isResolved ? (
                                    <span className="gc-badge-success px-2 py-0.5 rounded-md text-[10px] font-bold">
                                      برطرف شده
                                    </span>
                                  ) : (
                                    <span className="gc-badge-danger px-2 py-0.5 rounded-md text-[10px] font-bold tabular-nums">
                                      ناموفق ({entry.attempts || 1} تلاش)
                                    </span>
                                  )}

                                  {entry.ageRestricted && (
                                    <span className="gc-badge-warning px-2 py-0.5 rounded-md text-[10px] font-bold">
                                      +18 محدودیت سنی
                                    </span>
                                  )}

                                  <span className="text-[10px] gc-admin-muted flex items-center gap-1 tabular-nums">
                                    <Clock className="w-3 h-3" />
                                    {new Date(entry.lastTriedAt).toLocaleString('fa-IR')}
                                  </span>
                                </div>

                                <div className="flex items-center gap-1.5 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => handleRetrySingleFailed(entry)}
                                    disabled={isRowRetrying || isRetryingAllFailed}
                                    className="gc-admin-primary-btn px-3 py-1.5 rounded-lg text-[11px] font-bold flex items-center gap-1.5 cursor-pointer active:scale-95 disabled:opacity-50"
                                  >
                                    <RotateCcw className={`w-3.5 h-3.5 ${isRowRetrying ? 'animate-spin' : ''}`} />
                                    {isRowRetrying ? 'در حال تلاش...' : 'تلاش مجدد'}
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => handleDeleteFailedEntry(entry.id)}
                                    disabled={isRowRetrying || isRetryingAllFailed}
                                    className="gc-admin-subtle-btn p-1.5 rounded-lg text-xs cursor-pointer disabled:opacity-40"
                                    title="حذف از لیست"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </div>

                              {/* Download Link Row */}
                              <div className="flex items-center justify-between gap-2 gc-admin-code-box px-3 py-2 rounded-lg">
                                <div className="flex items-center gap-2 min-w-0 flex-1">
                                  <Link2 className="w-3.5 h-3.5 shrink-0 gc-admin-accent-text" />
                                  <span className="text-[11px] font-bold gc-admin-muted shrink-0">لینک دانلود:</span>
                                  <a
                                    href={entry.url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    dir="ltr"
                                    className="text-xs font-mono gc-admin-accent-text hover:underline truncate"
                                    title={entry.url}
                                  >
                                    {entry.url}
                                  </a>
                                </div>
                                <div className="flex items-center gap-1 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      navigator.clipboard.writeText(entry.url);
                                      setCopiedFailedUrlId(entry.id);
                                      setTimeout(() => setCopiedFailedUrlId(null), 1800);
                                    }}
                                    className="gc-admin-subtle-btn p-1 rounded-md cursor-pointer"
                                    title="کپی لینک"
                                  >
                                    {copiedFailedUrlId === entry.id ? (
                                      <Check className="w-3.5 h-3.5 gc-admin-accent-text" />
                                    ) : (
                                      <Copy className="w-3.5 h-3.5" />
                                    )}
                                  </button>
                                  <a
                                    href={entry.url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="gc-admin-subtle-btn p-1 rounded-md"
                                    title="باز کردن لینک"
                                  >
                                    <ExternalLink className="w-3.5 h-3.5" />
                                  </a>
                                </div>
                              </div>

                              {/* API Used & Failure Reason Details */}
                              <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs">
                                <div className="gc-admin-card p-2.5 rounded-lg space-y-1">
                                  <span className="text-[10px] font-bold gc-admin-muted block">
                                    API استفاده‌شده:
                                  </span>
                                  <div className="font-mono text-[11px] gc-admin-text break-words" dir="ltr">
                                    {entry.apiUsed || 'نامشخص'}
                                  </div>
                                </div>

                                <div className="gc-admin-card p-2.5 rounded-lg space-y-1">
                                  <span className="text-[10px] font-bold gc-admin-muted block">
                                    دلیل ناموفق شدن:
                                  </span>
                                  <div className="text-[11px] gc-admin-text leading-relaxed break-words">
                                    {entry.reason}
                                  </div>
                                  {entry.errorDetails && entry.errorDetails !== entry.reason && (
                                    <div className="text-[10px] gc-admin-muted font-mono break-all pt-0.5" dir="ltr">
                                      {entry.errorDetails}
                                    </div>
                                  )}
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    );
                  })()}
                </div>

                {/* 5-Stage Instagram Pipeline Debugger */}
                <InstagramPipelineDebugger />

                <div className="gc-admin-card p-5 rounded-2xl space-y-3">
                  <div className="flex items-center justify-between border-b gc-admin-divider pb-2">
                    <h5 className="text-xs font-bold gc-admin-text flex items-center gap-2">
                      <Inbox className="w-4 h-4 gc-admin-accent-text" />
                      لاگ‌های زنده سیستم ({systemLogsList.length})
                    </h5>
                    <button
                      type="button"
                      onClick={handleClearLogs}
                      disabled={systemLogsList.length === 0}
                      className="gc-admin-subtle-btn px-2.5 py-1 rounded-lg text-xs cursor-pointer disabled:opacity-40"
                    >
                      پاکسازی
                    </button>
                  </div>

                  <div className="max-h-60 overflow-y-auto space-y-2 font-mono text-[11px]">
                    {systemLogsList.length === 0 ? (
                      <div className="text-center py-6 gc-admin-muted font-sans text-xs">هیچ خطایی ثبت نشده است.</div>
                    ) : (
                      systemLogsList.map((log) => (
                        <div key={log.id} className="gc-admin-code-box p-2 rounded-lg">
                          [{log.level?.toUpperCase()}] {log.message}
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* Dedicated Instagram Debugger Tab */}
            {activeTab === 'instagram_debug' && (
              <div id="admin-panel-instagram-debugger-tab-content" className="admin-panel-instagram-debugger-tab-content space-y-6">
                <InstagramPipelineDebugger />
              </div>
            )}

            {/* 6. Settings Tab */}
            {activeTab === 'settings' && (
              <div className="w-full space-y-6">
                {/* Composio Settings Card inside Settings Tab */}
                <div className="gc-admin-card p-5 rounded-2xl space-y-4">
                  <div className="flex items-center justify-between border-b gc-admin-divider pb-3 gap-3 flex-wrap">
                    <div className="flex items-center gap-3">
                      <div className="gc-admin-icon-surface p-2.5 rounded-xl shrink-0">
                        <Instagram className="w-6 h-6" />
                      </div>
                      <div>
                        <h4 className="text-sm sm:text-base font-bold gc-admin-text flex items-center gap-2">
                          اتصال و تنظیمات Composio.dev اینستاگرام
                        </h4>
                        <p className="text-xs gc-admin-muted">مدیریت کلید API و همگام‌سازی پست‌های اکانت @esmaeelgray</p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => setActiveTab('composio')}
                      className="gc-admin-subtle-btn px-3.5 py-2 font-bold text-xs rounded-xl flex items-center gap-1.5 transition cursor-pointer shrink-0"
                    >
                      <span>مدیریت کامل Composio ←</span>
                    </button>
                  </div>

                  <div className="space-y-3">
                    <div className="space-y-1">
                      <label className="text-xs font-bold gc-admin-muted block">کلید API پلتفرم Composio:</label>
                      <input
                        type="password"
                        value={composioApiKey}
                        onChange={(e) => setComposioApiKey(e.target.value)}
                        placeholder="Composio API Key"
                        className="gc-admin-input w-full border rounded-xl px-3.5 py-2 text-xs font-mono outline-none"
                      />
                    </div>

                    <div className="flex items-center justify-between pt-1">
                      <span className="text-xs font-bold gc-admin-muted">اکانت هدف: <span className="gc-admin-accent-text font-mono">@esmaeelgray</span></span>
                      <button
                        type="button"
                        onClick={handleSaveComposioSettings}
                        disabled={isSavingComposio}
                        className="gc-admin-primary-btn px-4 py-2 font-bold text-xs rounded-xl transition cursor-pointer"
                      >
                        {isSavingComposio ? 'در حال ذخیره...' : 'ذخیره کلید API'}
                      </button>
                    </div>
                  </div>
                </div>

                {/* Unified API Providers Pool (Merged Apify + SocialCrawl.dev 18+ + Notepad) */}
                {(() => {
                  const allApifySlots = unifiedProviders.flatMap((r) =>
                    r.enabled === false
                      ? []
                      : [r.apifyApi1, r.apifyApi2].filter((s) => Boolean(s?.token?.trim()))
                  );
                  const activeApifyCount = allApifySlots.filter(
                    (s) => s.status !== 'exhausted' && s.status !== 'invalid'
                  ).length;

                  const allScSlots = unifiedProviders.flatMap((r) =>
                    r.enabled === false
                      ? []
                      : [r.socialcrawl, r.socialcrawl2].filter(
                          (s): s is UnifiedSocialCrawlSlot => Boolean(s?.apiKey?.trim())
                        )
                  );
                  const activeScCount = allScSlots.filter(
                    (s) => s.status !== 'exhausted' && s.status !== 'invalid'
                  ).length;

                  const renderSlotBadge = (
                    status: 'active' | 'exhausted' | 'invalid' | 'unknown' | undefined,
                    rowEnabled: boolean
                  ) => {
                    if (!rowEnabled) {
                      return (
                        <span className="gc-admin-meta-badge px-2 py-0.5 rounded-md text-[10px] font-bold">
                          غیرفعال
                        </span>
                      );
                    }
                    if (status === 'active') {
                      return (
                        <span className="gc-badge-success px-2 py-0.5 rounded-md text-[10px] font-bold">
                          فعال
                        </span>
                      );
                    }
                    if (status === 'exhausted') {
                      return (
                        <span className="gc-badge-warning px-2 py-0.5 rounded-md text-[10px] font-bold">
                          پایان اعتبار
                        </span>
                      );
                    }
                    if (status === 'invalid') {
                      return (
                        <span className="gc-badge-danger px-2 py-0.5 rounded-md text-[10px] font-bold">
                          نامعتبر
                        </span>
                      );
                    }
                    return (
                      <span className="gc-admin-meta-badge px-2 py-0.5 rounded-md text-[10px] font-bold">
                        تست نشده
                      </span>
                    );
                  };

                  return (
                    <div id="unified-api-providers-card" className="gc-admin-card p-5 rounded-2xl space-y-4">
                      {/* Compact Top Header */}
                      <div className="flex flex-col lg:flex-row lg:items-center justify-between border-b gc-admin-divider pb-3.5 gap-3">
                        <div className="flex items-start gap-3">
                          <div className="gc-admin-icon-accent p-2.5 rounded-xl shrink-0">
                            <Zap className="w-5 h-5" />
                          </div>
                          <div className="space-y-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <h4 className="text-sm sm:text-base font-bold gc-admin-text">
                                استخر یکپارچه APIهای Apify و SocialCrawl.dev (+18)
                              </h4>
                              <span className="gc-admin-meta-badge px-2 py-0.5 rounded-md text-[11px] font-bold tabular-nums">
                                Apify: {activeApifyCount}/{allApifySlots.length} فعال
                              </span>
                              <span className="gc-admin-meta-badge px-2 py-0.5 rounded-md text-[11px] font-bold tabular-nums">
                                SocialCrawl: {activeScCount}/{allScSlots.length} فعال
                              </span>
                            </div>
                            <p className="text-xs gc-admin-muted leading-relaxed">
                              ابتدا کلیدهای <span className="font-mono gc-admin-text">apify api 1</span> و <span className="font-mono gc-admin-text">apify api 2</span> به ترتیب اجرا و با اتمام اعتبار جابه‌جا می‌شوند؛ برای محتواهای +18 ناموفق، چرخش خودکار بین کلیدهای <span className="font-mono gc-admin-text">socialcrawl.dev</span> انجام می‌شود.
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 flex-wrap shrink-0">
                          <button
                            type="button"
                            id="btn-toggle-alt-api"
                            onClick={() =>
                              persistUnifiedProviders(unifiedProviders, {
                                overrideEnableAltApi: !enableAltApi,
                                showSavedBanner: true
                              })
                            }
                            className={`px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 border transition cursor-pointer ${
                              enableAltApi ? 'gc-badge-success' : 'gc-admin-subtle-btn'
                            }`}
                            title={enableAltApi ? 'غیرفعال کردن جایگزین +18' : 'فعال کردن جایگزین +18'}
                          >
                            <ShieldAlert className="w-3.5 h-3.5" />
                            <span>جایگزین +18: {enableAltApi ? 'فعال' : 'غیرفعال'}</span>
                          </button>

                          <button
                            type="button"
                            id="btn-test-all-unified-apis"
                            onClick={handleTestAllUnifiedProviders}
                            disabled={testingScope !== null || unifiedProviders.length === 0}
                            className="gc-admin-subtle-btn px-3 py-2 font-bold text-xs rounded-xl flex items-center gap-1.5 transition cursor-pointer disabled:opacity-50"
                          >
                            <RefreshCw className={`w-3.5 h-3.5 ${testingScope === 'ALL' ? 'animate-spin' : ''}`} />
                            <span>{testingScope === 'ALL' ? 'در حال بررسی...' : 'تست همه API ها'}</span>
                          </button>

                          <button
                            type="button"
                            id="btn-add-unified-provider-row"
                            onClick={handleAddUnifiedProviderRow}
                            className="gc-admin-primary-btn px-3.5 py-2 font-bold text-xs rounded-xl flex items-center gap-1.5 transition cursor-pointer active:scale-95"
                          >
                            <Plus className="w-4 h-4" />
                            <span>ADD</span>
                          </button>
                        </div>
                      </div>

                      {/* Compact Global Config Bar */}
                      <div className="gc-admin-inset p-3.5 rounded-xl grid grid-cols-1 md:grid-cols-3 gap-3 border gc-admin-divider">
                        <div className="space-y-1">
                          <label htmlFor="apify-actor-id-input" className="text-[11px] font-bold gc-admin-muted block">
                            شناسه اکتور Apify Actor ID:
                          </label>
                          <input
                            type="text"
                            id="apify-actor-id-input"
                            value={apifyActor}
                            onChange={(e) => setApifyActor(e.target.value)}
                            placeholder="apify~instagram-scraper"
                            className="gc-admin-input w-full border rounded-xl px-3 py-1.5 text-xs font-mono outline-none dir-ltr text-left"
                          />
                        </div>

                        <div className="space-y-1">
                          <label htmlFor="alt-endpoint-url-input" className="text-[11px] font-bold gc-admin-muted block">
                            آدرس پایه SocialCrawl.dev Base URL:
                          </label>
                          <input
                            type="text"
                            id="alt-endpoint-url-input"
                            value={altEndpointUrl}
                            onChange={(e) => setAltEndpointUrl(e.target.value)}
                            placeholder="https://www.socialcrawl.dev"
                            className="gc-admin-input w-full border rounded-xl px-3 py-1.5 text-xs font-mono outline-none dir-ltr text-left"
                          />
                        </div>

                        <div className="space-y-1">
                          <label htmlFor="alt-api-test-url-input" className="text-[11px] font-bold gc-admin-muted block">
                            لینک تست زنده +18 (پیش‌فرض):
                          </label>
                          <input
                            type="url"
                            id="alt-api-test-url-input"
                            value={altTestUrl}
                            onChange={(e) => setAltTestUrl(e.target.value)}
                            placeholder="https://www.instagram.com/p/DfsMaVAOH2x/"
                            className="gc-admin-input w-full border rounded-xl px-3 py-1.5 text-xs font-mono outline-none dir-ltr text-left"
                          />
                        </div>
                      </div>

                      {/* 4-Row Provider Entries */}
                      <div className="space-y-3">
                        {unifiedProviders.length === 0 ? (
                          <div className="gc-admin-inset p-6 rounded-xl text-center space-y-3 border border-dashed gc-admin-divider">
                            <p className="text-xs gc-admin-muted">هنوز هیچ سطری ثبت نشده است. با دکمه ADD اولین سطر چهارردیفه را بسازید.</p>
                            <button
                              type="button"
                              onClick={handleAddUnifiedProviderRow}
                              className="gc-admin-primary-btn px-4 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                            >
                              <Plus className="w-4 h-4" />
                              <span>ADD</span>
                            </button>
                          </div>
                        ) : (
                          unifiedProviders.map((row, idx) => {
                            const isEnabled = row.enabled !== false;
                            const isRowTesting = testingScope === row.id;
                            const key1RevealId = `${row.id}-apify1`;
                            const key2RevealId = `${row.id}-apify2`;
                            const keyScRevealId = `${row.id}-sc`;
                            const keySc2RevealId = `${row.id}-sc2`;

                            return (
                              <div
                                key={row.id}
                                className={`gc-admin-inset p-3.5 rounded-xl border gc-admin-divider space-y-2.5 transition ${
                                  !isEnabled ? 'opacity-60' : ''
                                }`}
                              >
                                {/* Compact Row Toolbar */}
                                <div className="flex items-center justify-between gap-2 pb-2 border-b gc-admin-divider flex-wrap">
                                  <div className="flex items-center gap-2">
                                    <span className="gc-badge-primary px-2 py-0.5 rounded-md text-[11px] font-mono tabular-nums shrink-0">
                                      #{idx + 1}
                                    </span>
                                    <span className="text-xs font-bold gc-admin-text truncate max-w-[220px]">
                                      {row.name?.trim() || `اکانت ${idx + 1}`}
                                    </span>
                                    {!isEnabled && (
                                      <span className="gc-admin-meta-badge px-2 py-0.5 rounded-md text-[10px] font-bold">
                                        غیرفعال
                                      </span>
                                    )}
                                  </div>

                                  <div className="flex items-center gap-1 shrink-0">
                                    <button
                                      type="button"
                                      onClick={() => handleMoveUnifiedProviderRow(idx, -1)}
                                      disabled={idx === 0}
                                      title="افزایش اولویت"
                                      className="gc-admin-subtle-btn p-1.5 rounded-lg cursor-pointer disabled:opacity-35"
                                    >
                                      <ArrowUp className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleMoveUnifiedProviderRow(idx, 1)}
                                      disabled={idx === unifiedProviders.length - 1}
                                      title="کاهش اولویت"
                                      className="gc-admin-subtle-btn p-1.5 rounded-lg cursor-pointer disabled:opacity-35"
                                    >
                                      <ArrowDown className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleTestSingleUnifiedRow(row)}
                                      disabled={testingScope !== null}
                                      className="gc-admin-subtle-btn px-2.5 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50"
                                    >
                                      <RefreshCw className={`w-3 h-3 ${isRowTesting ? 'animate-spin' : ''}`} />
                                      <span>{isRowTesting ? 'تست...' : 'تست ردیف'}</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleToggleUnifiedProviderEnabled(row.id)}
                                      title={isEnabled ? 'غیرفعال کردن سطر' : 'فعال کردن سطر'}
                                      className={`p-1 cursor-pointer ${isEnabled ? 'gc-admin-toggle-on' : 'gc-admin-toggle-off'}`}
                                    >
                                      {isEnabled ? <ToggleRight className="w-6 h-6" /> : <ToggleLeft className="w-6 h-6" />}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleRemoveUnifiedProviderRow(row.id)}
                                      title="حذف سطر"
                                      className="btn-admin-action-delete p-1.5 rounded-lg cursor-pointer"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                </div>

                                {/* 5 Fields in One Shared Row: name | apify api 1 | apify api 2 | socialcrawl.dev 1 | socialcrawl.dev 2 */}
                                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-[minmax(0,0.68fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)] gap-3 items-start">
                                  {/* Field 1: name */}
                                  <div className="space-y-1.5 min-w-0">
                                    <div className="flex items-center justify-between gap-1.5 min-h-[20px]">
                                      <label
                                        htmlFor={`unified-name-${row.id}`}
                                        className="text-[11px] font-bold font-mono gc-admin-text dir-ltr"
                                      >
                                        name
                                      </label>
                                    </div>
                                    <input
                                      id={`unified-name-${row.id}`}
                                      type="text"
                                      value={row.name}
                                      onChange={(e) => handleUpdateProviderRowName(row.id, e.target.value)}
                                      placeholder={`اکانت ${idx + 1}`}
                                      className="gc-admin-input w-full border rounded-xl px-2.5 py-1.5 text-xs font-bold outline-none"
                                    />
                                  </div>

                                  {/* Field 2: apify api 1 */}
                                  {(() => {
                                    const scopeKey = `${row.id}::apify1`;
                                    const isSlotTesting =
                                      testingScope === scopeKey || testingScope === row.id || testingScope === 'ALL';
                                    const fb = slotTestFeedback[scopeKey];
                                    const errorOrMsg = fb?.text || (row.apifyApi1?.status !== 'active' ? row.apifyApi1?.lastError : undefined);
                                    return (
                                      <div className="space-y-1.5 min-w-0">
                                        <div className="flex items-center justify-between gap-1.5 min-h-[20px]">
                                          <label
                                            htmlFor={`unified-apify1-${row.id}`}
                                            className="text-[11px] font-bold font-mono gc-admin-text dir-ltr truncate"
                                          >
                                            apify api 1
                                          </label>
                                        </div>
                                        <div className="flex items-center gap-1">
                                          <input
                                            id={`unified-apify1-${row.id}`}
                                            type={revealedFields[key1RevealId] ? 'text' : 'password'}
                                            value={row.apifyApi1?.token || ''}
                                            onChange={(e) => handleUpdateApifySlot(row.id, 'apifyApi1', e.target.value)}
                                            placeholder="apify_api_..."
                                            className="gc-admin-input flex-1 min-w-0 border rounded-xl px-2.5 py-1.5 text-xs font-mono outline-none dir-ltr text-left"
                                          />
                                          <button
                                            type="button"
                                            onClick={() => toggleRevealField(key1RevealId)}
                                            title={revealedFields[key1RevealId] ? 'مخفی کردن' : 'نمایش'}
                                            className="gc-admin-subtle-btn p-1.5 rounded-lg cursor-pointer shrink-0"
                                          >
                                            {revealedFields[key1RevealId] ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() => handleCopyProviderKey(key1RevealId, row.apifyApi1?.token || '')}
                                            disabled={!row.apifyApi1?.token}
                                            title="کپی کلید"
                                            className="gc-admin-subtle-btn p-1.5 rounded-lg cursor-pointer shrink-0 disabled:opacity-40"
                                          >
                                            {copiedFieldKey === key1RevealId ? (
                                              <Check className="w-3.5 h-3.5 gc-admin-accent-text" />
                                            ) : (
                                              <Copy className="w-3.5 h-3.5" />
                                            )}
                                          </button>
                                        </div>

                                        {/* Test Button & Status Badge Side-by-Side Directly Under apify api 1, Results Below */}
                                        <div className="space-y-1.5 pt-0.5">
                                          <div className="flex items-center justify-start gap-2">
                                            <button
                                              type="button"
                                              onClick={() => handleTestSingleUnifiedSlot(row, 'apifyApi1')}
                                              disabled={testingScope !== null || !row.apifyApi1?.token?.trim()}
                                              className="gc-admin-subtle-btn px-2.5 py-1 rounded-lg text-[10px] font-bold flex items-center gap-1 cursor-pointer disabled:opacity-45"
                                            >
                                              <RefreshCw className={`w-3 h-3 ${isSlotTesting ? 'animate-spin' : ''}`} />
                                              <span>{isSlotTesting ? 'تست...' : 'تست'}</span>
                                            </button>
                                            {renderSlotBadge(row.apifyApi1?.status, isEnabled)}
                                          </div>

                                          {(row.apifyApi1?.username ||
                                            typeof row.apifyApi1?.remainingCreditUsd === 'number' ||
                                            errorOrMsg) && (
                                            <div className="space-y-0.5">
                                              {(row.apifyApi1?.username ||
                                                typeof row.apifyApi1?.remainingCreditUsd === 'number') && (
                                                <div className="flex items-center gap-2 flex-wrap text-[10px] gc-admin-muted">
                                                  {row.apifyApi1?.username && (
                                                    <span className="font-mono dir-ltr">@{row.apifyApi1.username}</span>
                                                  )}
                                                  {typeof row.apifyApi1?.remainingCreditUsd === 'number' && (
                                                    <span className="font-mono dir-ltr tabular-nums">
                                                      ${row.apifyApi1.remainingCreditUsd.toFixed(2)}
                                                    </span>
                                                  )}
                                                </div>
                                              )}
                                              {errorOrMsg && (
                                                <p
                                                  className={`text-[10px] leading-snug break-words ${
                                                    fb?.ok || row.apifyApi1?.status === 'active'
                                                      ? 'gc-admin-accent-text'
                                                      : 'gc-admin-muted'
                                                  }`}
                                                >
                                                  {errorOrMsg}
                                                </p>
                                              )}
                                            </div>
                                          )}
                                        </div>
                                      </div>
                                    );
                                  })()}

                                  {/* Field 3: apify api 2 */}
                                  {(() => {
                                    const scopeKey = `${row.id}::apify2`;
                                    const isSlotTesting =
                                      testingScope === scopeKey || testingScope === row.id || testingScope === 'ALL';
                                    const fb = slotTestFeedback[scopeKey];
                                    const errorOrMsg = fb?.text || (row.apifyApi2?.status !== 'active' ? row.apifyApi2?.lastError : undefined);
                                    return (
                                      <div className="space-y-1.5 min-w-0">
                                        <div className="flex items-center justify-between gap-1.5 min-h-[20px]">
                                          <label
                                            htmlFor={`unified-apify2-${row.id}`}
                                            className="text-[11px] font-bold font-mono gc-admin-text dir-ltr truncate"
                                          >
                                            apify api 2
                                          </label>
                                        </div>
                                        <div className="flex items-center gap-1">
                                          <input
                                            id={`unified-apify2-${row.id}`}
                                            type={revealedFields[key2RevealId] ? 'text' : 'password'}
                                            value={row.apifyApi2?.token || ''}
                                            onChange={(e) => handleUpdateApifySlot(row.id, 'apifyApi2', e.target.value)}
                                            placeholder="apify_api_..."
                                            className="gc-admin-input flex-1 min-w-0 border rounded-xl px-2.5 py-1.5 text-xs font-mono outline-none dir-ltr text-left"
                                          />
                                          <button
                                            type="button"
                                            onClick={() => toggleRevealField(key2RevealId)}
                                            title={revealedFields[key2RevealId] ? 'مخفی کردن' : 'نمایش'}
                                            className="gc-admin-subtle-btn p-1.5 rounded-lg cursor-pointer shrink-0"
                                          >
                                            {revealedFields[key2RevealId] ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() => handleCopyProviderKey(key2RevealId, row.apifyApi2?.token || '')}
                                            disabled={!row.apifyApi2?.token}
                                            title="کپی کلید"
                                            className="gc-admin-subtle-btn p-1.5 rounded-lg cursor-pointer shrink-0 disabled:opacity-40"
                                          >
                                            {copiedFieldKey === key2RevealId ? (
                                              <Check className="w-3.5 h-3.5 gc-admin-accent-text" />
                                            ) : (
                                              <Copy className="w-3.5 h-3.5" />
                                            )}
                                          </button>
                                        </div>

                                        {/* Test Button & Status Badge Side-by-Side Directly Under apify api 2, Results Below */}
                                        <div className="space-y-1.5 pt-0.5">
                                          <div className="flex items-center justify-start gap-2">
                                            <button
                                              type="button"
                                              onClick={() => handleTestSingleUnifiedSlot(row, 'apifyApi2')}
                                              disabled={testingScope !== null || !row.apifyApi2?.token?.trim()}
                                              className="gc-admin-subtle-btn px-2.5 py-1 rounded-lg text-[10px] font-bold flex items-center gap-1 cursor-pointer disabled:opacity-45"
                                            >
                                              <RefreshCw className={`w-3 h-3 ${isSlotTesting ? 'animate-spin' : ''}`} />
                                              <span>{isSlotTesting ? 'تست...' : 'تست'}</span>
                                            </button>
                                            {renderSlotBadge(row.apifyApi2?.status, isEnabled)}
                                          </div>

                                          {(row.apifyApi2?.username ||
                                            typeof row.apifyApi2?.remainingCreditUsd === 'number' ||
                                            errorOrMsg) && (
                                            <div className="space-y-0.5">
                                              {(row.apifyApi2?.username ||
                                                typeof row.apifyApi2?.remainingCreditUsd === 'number') && (
                                                <div className="flex items-center gap-2 flex-wrap text-[10px] gc-admin-muted">
                                                  {row.apifyApi2?.username && (
                                                    <span className="font-mono dir-ltr">@{row.apifyApi2.username}</span>
                                                  )}
                                                  {typeof row.apifyApi2?.remainingCreditUsd === 'number' && (
                                                    <span className="font-mono dir-ltr tabular-nums">
                                                      ${row.apifyApi2.remainingCreditUsd.toFixed(2)}
                                                    </span>
                                                  )}
                                                </div>
                                              )}
                                              {errorOrMsg && (
                                                <p
                                                  className={`text-[10px] leading-snug break-words ${
                                                    fb?.ok || row.apifyApi2?.status === 'active'
                                                      ? 'gc-admin-accent-text'
                                                      : 'gc-admin-muted'
                                                  }`}
                                                >
                                                  {errorOrMsg}
                                                </p>
                                              )}
                                            </div>
                                          )}
                                        </div>
                                      </div>
                                    );
                                  })()}

                                  {/* Field 4: socialcrawl.dev 1 */}
                                  {(() => {
                                    const scopeKey = `${row.id}::sc`;
                                    const isSlotTesting =
                                      testingScope === scopeKey || testingScope === row.id || testingScope === 'ALL';
                                    const fb = slotTestFeedback[scopeKey];
                                    const errorOrMsg = fb?.text || (row.socialcrawl?.status !== 'active' ? row.socialcrawl?.lastError : undefined);
                                    return (
                                      <div className="space-y-1.5 min-w-0">
                                        <div className="flex items-center justify-between gap-1.5 min-h-[20px]">
                                          <label
                                            htmlFor={`unified-sc-${row.id}`}
                                            className="text-[11px] font-bold font-mono gc-admin-text dir-ltr truncate"
                                          >
                                            socialcrawl.dev 1
                                          </label>
                                        </div>
                                        <div className="flex items-center gap-1">
                                          <input
                                            id={`unified-sc-${row.id}`}
                                            type={revealedFields[keyScRevealId] ? 'text' : 'password'}
                                            value={row.socialcrawl?.apiKey || ''}
                                            onChange={(e) => handleUpdateSocialCrawlSlot(row.id, 'socialcrawl', e.target.value)}
                                            placeholder="sc_..."
                                            className="gc-admin-input flex-1 min-w-0 border rounded-xl px-2.5 py-1.5 text-xs font-mono outline-none dir-ltr text-left"
                                          />
                                          <button
                                            type="button"
                                            onClick={() => toggleRevealField(keyScRevealId)}
                                            title={revealedFields[keyScRevealId] ? 'مخفی کردن' : 'نمایش'}
                                            className="gc-admin-subtle-btn p-1.5 rounded-lg cursor-pointer shrink-0"
                                          >
                                            {revealedFields[keyScRevealId] ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() => handleCopyProviderKey(keyScRevealId, row.socialcrawl?.apiKey || '')}
                                            disabled={!row.socialcrawl?.apiKey}
                                            title="کپی کلید"
                                            className="gc-admin-subtle-btn p-1.5 rounded-lg cursor-pointer shrink-0 disabled:opacity-40"
                                          >
                                            {copiedFieldKey === keyScRevealId ? (
                                              <Check className="w-3.5 h-3.5 gc-admin-accent-text" />
                                            ) : (
                                              <Copy className="w-3.5 h-3.5" />
                                            )}
                                          </button>
                                        </div>

                                        {/* Test Button & Status Badge Side-by-Side Directly Under socialcrawl.dev 1, Results Below */}
                                        <div className="space-y-1.5 pt-0.5">
                                          <div className="flex items-center justify-start gap-2">
                                            <button
                                              type="button"
                                              onClick={() => handleTestSingleUnifiedSlot(row, 'socialcrawl')}
                                              disabled={testingScope !== null || !row.socialcrawl?.apiKey?.trim()}
                                              className="gc-admin-subtle-btn px-2.5 py-1 rounded-lg text-[10px] font-bold flex items-center gap-1 cursor-pointer disabled:opacity-45"
                                            >
                                              <RefreshCw className={`w-3 h-3 ${isSlotTesting ? 'animate-spin' : ''}`} />
                                              <span>{isSlotTesting ? 'تست...' : 'تست'}</span>
                                            </button>
                                            {renderSlotBadge(row.socialcrawl?.status, isEnabled)}
                                          </div>

                                          {(typeof row.socialcrawl?.remainingCredits === 'number' || errorOrMsg) && (
                                            <div className="space-y-0.5">
                                              {typeof row.socialcrawl?.remainingCredits === 'number' && (
                                                <div className="text-[10px] font-mono gc-admin-muted tabular-nums">
                                                  {row.socialcrawl.remainingCredits} کردیت (+18)
                                                </div>
                                              )}
                                              {errorOrMsg && (
                                                <p
                                                  className={`text-[10px] leading-snug break-words ${
                                                    fb?.ok || row.socialcrawl?.status === 'active'
                                                      ? 'gc-admin-accent-text'
                                                      : 'gc-admin-muted'
                                                  }`}
                                                >
                                                  {errorOrMsg}
                                                </p>
                                              )}
                                            </div>
                                          )}
                                        </div>
                                      </div>
                                    );
                                  })()}

                                  {/* Field 5: socialcrawl.dev 2 */}
                                  {(() => {
                                    const scopeKey = `${row.id}::sc2`;
                                    const isSlotTesting =
                                      testingScope === scopeKey || testingScope === row.id || testingScope === 'ALL';
                                    const fb = slotTestFeedback[scopeKey];
                                    const errorOrMsg = fb?.text || (row.socialcrawl2?.status !== 'active' ? row.socialcrawl2?.lastError : undefined);
                                    return (
                                      <div className="space-y-1.5 min-w-0">
                                        <div className="flex items-center justify-between gap-1.5 min-h-[20px]">
                                          <label
                                            htmlFor={`unified-sc2-${row.id}`}
                                            className="text-[11px] font-bold font-mono gc-admin-text dir-ltr truncate"
                                          >
                                            socialcrawl.dev 2
                                          </label>
                                        </div>
                                        <div className="flex items-center gap-1">
                                          <input
                                            id={`unified-sc2-${row.id}`}
                                            type={revealedFields[keySc2RevealId] ? 'text' : 'password'}
                                            value={row.socialcrawl2?.apiKey || ''}
                                            onChange={(e) => handleUpdateSocialCrawlSlot(row.id, 'socialcrawl2', e.target.value)}
                                            placeholder="sc_..."
                                            className="gc-admin-input flex-1 min-w-0 border rounded-xl px-2.5 py-1.5 text-xs font-mono outline-none dir-ltr text-left"
                                          />
                                          <button
                                            type="button"
                                            onClick={() => toggleRevealField(keySc2RevealId)}
                                            title={revealedFields[keySc2RevealId] ? 'مخفی کردن' : 'نمایش'}
                                            className="gc-admin-subtle-btn p-1.5 rounded-lg cursor-pointer shrink-0"
                                          >
                                            {revealedFields[keySc2RevealId] ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() => handleCopyProviderKey(keySc2RevealId, row.socialcrawl2?.apiKey || '')}
                                            disabled={!row.socialcrawl2?.apiKey}
                                            title="کپی کلید"
                                            className="gc-admin-subtle-btn p-1.5 rounded-lg cursor-pointer shrink-0 disabled:opacity-40"
                                          >
                                            {copiedFieldKey === keySc2RevealId ? (
                                              <Check className="w-3.5 h-3.5 gc-admin-accent-text" />
                                            ) : (
                                              <Copy className="w-3.5 h-3.5" />
                                            )}
                                          </button>
                                        </div>

                                        {/* Test Button & Status Badge Side-by-Side Directly Under socialcrawl.dev 2, Results Below */}
                                        <div className="space-y-1.5 pt-0.5">
                                          <div className="flex items-center justify-start gap-2">
                                            <button
                                              type="button"
                                              onClick={() => handleTestSingleUnifiedSlot(row, 'socialcrawl2')}
                                              disabled={testingScope !== null || !row.socialcrawl2?.apiKey?.trim()}
                                              className="gc-admin-subtle-btn px-2.5 py-1 rounded-lg text-[10px] font-bold flex items-center gap-1 cursor-pointer disabled:opacity-45"
                                            >
                                              <RefreshCw className={`w-3 h-3 ${isSlotTesting ? 'animate-spin' : ''}`} />
                                              <span>{isSlotTesting ? 'تست...' : 'تست'}</span>
                                            </button>
                                            {renderSlotBadge(row.socialcrawl2?.status, isEnabled)}
                                          </div>

                                          {(typeof row.socialcrawl2?.remainingCredits === 'number' || errorOrMsg) && (
                                            <div className="space-y-0.5">
                                              {typeof row.socialcrawl2?.remainingCredits === 'number' && (
                                                <div className="text-[10px] font-mono gc-admin-muted tabular-nums">
                                                  {row.socialcrawl2.remainingCredits} کردیت (+18)
                                                </div>
                                              )}
                                              {errorOrMsg && (
                                                <p
                                                  className={`text-[10px] leading-snug break-words ${
                                                    fb?.ok || row.socialcrawl2?.status === 'active'
                                                      ? 'gc-admin-accent-text'
                                                      : 'gc-admin-muted'
                                                  }`}
                                                >
                                                  {errorOrMsg}
                                                </p>
                                              )}
                                            </div>
                                          )}
                                        </div>
                                      </div>
                                    );
                                  })()}
                                </div>
                              </div>
                            );
                          })
                        )}
                      </div>

                      {providerTestResult && (
                        <div
                          className={`p-3 rounded-xl text-xs font-bold flex flex-col gap-1 ${
                            providerTestResult.ok ? 'gc-admin-notice-accent' : 'gc-admin-notice'
                          }`}
                        >
                          <span>{providerTestResult.message}</span>
                          {providerTestResult.details && (
                            <span className="text-[11px] font-mono gc-admin-muted">{providerTestResult.details}</span>
                          )}
                        </div>
                      )}

                      {/* Footer Actions */}
                      <div className="flex items-center justify-between gap-3 pt-2 border-t gc-admin-divider flex-wrap">
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            id="btn-add-unified-provider-row-bottom"
                            onClick={handleAddUnifiedProviderRow}
                            className="gc-admin-subtle-btn px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer transition"
                          >
                            <Plus className="w-4 h-4" />
                            <span>ADD</span>
                          </button>
                          {providerSaveSuccess && (
                            <span className="text-xs font-bold gc-admin-accent-text flex items-center gap-1">
                              <Check className="w-4 h-4" />
                              تنظیمات یکپارچه APIها ذخیره شد.
                            </span>
                          )}
                        </div>

                        <button
                          type="button"
                          id="btn-save-unified-providers"
                          onClick={() => persistUnifiedProviders(unifiedProviders, { showSavedBanner: true })}
                          disabled={isSavingProviders}
                          className="gc-admin-primary-btn px-4 py-2 font-bold text-xs rounded-xl flex items-center gap-1.5 transition cursor-pointer disabled:opacity-50"
                        >
                          <Save className="w-4 h-4" />
                          <span>{isSavingProviders ? 'در حال ذخیره...' : 'ذخیره تنظیمات'}</span>
                        </button>
                      </div>
                    </div>
                  );
                })()}

                {/* PHP CDN Host Settings Card */}
                <div className="gc-admin-card p-5 rounded-2xl space-y-4">
                  <div className="flex items-center justify-between border-b gc-admin-divider pb-3 gap-3 flex-wrap">
                    <div className="flex items-center gap-3">
                      <div className="gc-admin-icon-surface p-2.5 rounded-xl shrink-0">
                        <HardDrive className="w-6 h-6" />
                      </div>
                      <div>
                        <h4 className="text-sm sm:text-base font-bold gc-admin-text flex items-center gap-2">
                          تنظیمات هاست اختصاصی CDN (upc.geekclub.ir)
                        </h4>
                        <p className="text-xs gc-admin-muted">انتقال خودکار تصاویر و ویدیوهای دریافتی به سرور CDN اختصاصی</p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={handleTestCDNHealth}
                      disabled={isTestingCdn}
                      className="gc-admin-subtle-btn px-3.5 py-2 font-bold text-xs rounded-xl flex items-center gap-1.5 transition cursor-pointer shrink-0"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${isTestingCdn ? 'animate-spin' : ''}`} />
                      <span>{isTestingCdn ? 'در حال تست...' : 'تست اتصال CDN'}</span>
                    </button>
                  </div>

                  <div className="space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <label className="text-xs font-bold gc-admin-muted block">آدرس Endpoint آپلود CDN:</label>
                        <input
                          type="text"
                          id="cdn-endpoint-input"
                          value={cdnEndpoint}
                          onChange={(e) => setCdnEndpoint(e.target.value)}
                          placeholder="https://upc.geekclub.ir/upload.php"
                          className="gc-admin-input w-full border rounded-xl px-3.5 py-2 text-xs font-mono outline-none"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-xs font-bold gc-admin-muted block">توکن امنیتی (X-Api-Token):</label>
                        <input
                          type="password"
                          id="cdn-token-input"
                          value={cdnToken}
                          onChange={(e) => setCdnToken(e.target.value)}
                          placeholder="توکن امنیتی آپلود CDN"
                          className="gc-admin-input w-full border rounded-xl px-3.5 py-2 text-xs font-mono outline-none"
                        />
                      </div>
                    </div>

                    {cdnHealthReport && (
                      <div className={`p-3 rounded-xl text-xs font-bold flex flex-col gap-1 ${
                        cdnHealthReport.ok ? 'gc-admin-notice-accent' : 'gc-admin-notice'
                      }`}>
                        <span>{cdnHealthReport.message}</span>
                        {cdnHealthReport.details && <span className="text-[11px] gc-admin-muted font-mono">{cdnHealthReport.details}</span>}
                      </div>
                    )}

                    <div className="flex items-center justify-between pt-1">
                      {cdnSaveSuccess && (
                        <span className="text-xs font-bold gc-admin-accent-text flex items-center gap-1">
                          <Check className="w-4 h-4" />
                          تنظیمات CDN ذخیره شد.
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={handleSaveCdnSettings}
                        className="gc-admin-primary-btn mr-auto px-4 py-2 font-bold text-xs rounded-xl transition cursor-pointer"
                      >
                        ذخیره تنظیمات CDN
                      </button>
                    </div>

                    {/* Live CDN 6-Slot Concurrency & Queue Monitor */}
                    <div className="mt-4 pt-4 border-t gc-admin-divider space-y-3">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                        <div>
                          <h5 className="text-xs sm:text-sm font-bold gc-admin-text flex items-center gap-1.5">
                            <Clock className="w-4 h-4 gc-admin-accent-text shrink-0" />
                            <span>وضعیت صف و ظرفیت همزمان هاست دانلود (حداکثر ۶ آپلود همزمان)</span>
                          </h5>
                          <p className="text-[11px] gc-admin-muted">
                            سهمیه مشترک ویدیو و تصویر برای <span className="font-mono">geekclub.ir</span> و <span className="font-mono">forum.geekclub.ir</span> روی <span className="font-mono">upload.php</span>
                          </p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0 flex-wrap">
                          <button
                            type="button"
                            onClick={() => setCdnAutoRefresh((prev) => !prev)}
                            className={`px-3 py-1.5 font-bold text-[11px] rounded-xl border transition cursor-pointer whitespace-nowrap flex items-center gap-1.5 ${
                              cdnAutoRefresh
                                ? 'gc-admin-notice-accent border-emerald-500/30'
                                : 'gc-admin-subtle-btn gc-admin-divider'
                            }`}
                          >
                            <span className={`w-1.5 h-1.5 rounded-full ${cdnAutoRefresh ? 'bg-emerald-500 animate-pulse' : 'bg-current opacity-40'}`} />
                            <span>{cdnAutoRefresh ? 'پایش خودکار فعال (۴ ثانیه)' : 'پایش خودکار خاموش'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => fetchCdnQueueStatus(false)}
                            disabled={isLoadingCdnQueue}
                            className="gc-admin-subtle-btn px-3 py-1.5 font-bold text-[11px] rounded-xl flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap disabled:opacity-50"
                          >
                            <RefreshCw className={`w-3.5 h-3.5 ${isLoadingCdnQueue ? 'animate-spin' : ''}`} />
                            <span>{isLoadingCdnQueue ? 'در حال بروزرسانی...' : 'بروزرسانی وضعیت'}</span>
                          </button>
                        </div>
                      </div>

                      {cdnQueueError && (
                        <div className="gc-admin-notice p-2.5 rounded-xl text-[11px] font-bold flex items-center gap-2">
                          <AlertTriangle className="w-4 h-4 shrink-0" />
                          <span>{cdnQueueError}</span>
                        </div>
                      )}

                      {isLoadingCdnQueue && !cdnQueueData ? (
                        <div className="grid grid-cols-2 lg:grid-cols-4 border gc-admin-divider rounded-xl divide-y sm:divide-y-0 sm:divide-x sm:divide-x-reverse gc-admin-divider animate-pulse">
                          {[0, 1, 2, 3].map((i) => (
                            <div key={i} className="p-3 space-y-2">
                              <div className="h-3 w-24 rounded bg-current opacity-10" />
                              <div className="h-5 w-14 rounded bg-current opacity-15" />
                            </div>
                          ))}
                        </div>
                      ) : cdnQueueData ? (
                        <div className="space-y-3">
                          {(() => {
                            const { remote, local } = cdnQueueData;
                            const activeSlots = remote.available ? remote.activeSlots : local.activeCount;
                            const maxConcurrent = remote.available ? remote.maxConcurrent : local.maxConcurrent;
                            const usagePercent = Math.min(100, Math.round((activeSlots / Math.max(1, maxConcurrent)) * 100));
                            const remoteStatusLabel = !remote.available
                              ? 'نیاز به بروزرسانی'
                              : remote.activeSlots >= remote.maxConcurrent
                                ? 'تکمیل ظرفیت'
                                : 'ظرفیت آزاد';
                            const queueLoadLabel = !remote.available
                              ? 'نامشخص'
                              : remote.waitingCount === 0
                                ? 'بدون صف'
                                : remote.waitingCount >= remote.maxQueueSize
                                  ? 'صف تکمیل'
                                  : 'در حال انتظار';

                            return (
                              <>
                                <div className="grid grid-cols-2 lg:grid-cols-4 border gc-admin-divider rounded-xl divide-y lg:divide-y-0 lg:divide-x lg:divide-x-reverse gc-admin-divider">
                                  <div className="p-3 space-y-1.5">
                                    <div className="flex items-center justify-between gap-2">
                                      <span className="text-[11px] gc-admin-muted">اسلات فعال هاست</span>
                                      <span
                                        className={`text-[10px] font-bold px-2 py-0.5 rounded-md whitespace-nowrap ${
                                          !remote.available
                                            ? 'gc-admin-notice'
                                            : remote.activeSlots >= remote.maxConcurrent
                                              ? 'gc-admin-notice'
                                              : 'gc-admin-notice-accent'
                                        }`}
                                      >
                                        {remoteStatusLabel}
                                      </span>
                                    </div>
                                    <div className="text-sm sm:text-base font-bold gc-admin-text tabular-nums">
                                      {remote.available ? `${remote.activeSlots} از ${remote.maxConcurrent}` : '— / 6'}
                                    </div>
                                    <div className="w-full h-1.5 rounded-full overflow-hidden bg-black/10 dark:bg-white/10">
                                      <div
                                        className={`h-full transition-all duration-300 ${
                                          usagePercent >= 100 ? 'bg-amber-500' : 'bg-emerald-500'
                                        }`}
                                        style={{ width: `${usagePercent}%` }}
                                      />
                                    </div>
                                  </div>

                                  <div className="p-3 space-y-1.5">
                                    <div className="flex items-center justify-between gap-2">
                                      <span className="text-[11px] gc-admin-muted">صف انتظار سراسری</span>
                                      <span className="text-[10px] font-bold gc-admin-muted whitespace-nowrap">{queueLoadLabel}</span>
                                    </div>
                                    <div className="text-sm sm:text-base font-bold gc-admin-text tabular-nums">
                                      {remote.available ? `${remote.waitingCount} از ${remote.maxQueueSize}` : '— / 24'}
                                    </div>
                                    <p className="text-[10px] gc-admin-muted tabular-nums">
                                      حداکثر انتظار PHP: {remote.maxWaitSeconds} ثانیه
                                    </p>
                                  </div>

                                  <div className="p-3 space-y-1.5">
                                    <span className="text-[11px] gc-admin-muted block">صف محلی سرور گیک کلاب</span>
                                    <div className="text-sm sm:text-base font-bold gc-admin-text tabular-nums">
                                      {local.activeCount} فعال · {local.waitingCount} در انتظار
                                    </div>
                                    <p className="text-[10px] gc-admin-muted tabular-nums">
                                      سقف ارسال همزمان سرور: {local.maxConcurrent} فایل
                                    </p>
                                  </div>

                                  <div className="p-3 space-y-1.5">
                                    <span className="text-[11px] gc-admin-muted block">آمار انتقال سرور</span>
                                    <div className="text-xs sm:text-sm font-bold gc-admin-text tabular-nums flex items-center gap-2 flex-wrap">
                                      <span className="gc-admin-accent-text">{local.totalCompleted} موفق</span>
                                      <span className="gc-admin-muted">·</span>
                                      <span>{local.totalRetried} تلاش مجدد</span>
                                      <span className="gc-admin-muted">·</span>
                                      <span>{local.totalFailed} خطا</span>
                                    </div>
                                    <p className="text-[10px] gc-admin-muted tabular-nums">
                                      فایل‌های ویدیو و تصویر
                                    </p>
                                  </div>
                                </div>

                                {remote.available && Array.isArray(remote.bySite) && remote.bySite.length > 0 && (
                                  <div className="space-y-1.5">
                                    <span className="text-[11px] font-bold gc-admin-muted block">
                                      تفکیک مصرف و صف بر اساس سایت:
                                    </span>
                                    <div className="grid grid-cols-1 sm:grid-cols-2 border gc-admin-divider rounded-xl divide-y sm:divide-y-0 sm:divide-x sm:divide-x-reverse gc-admin-divider">
                                      {remote.bySite.map((site) => {
                                        const siteStatusText = site.activeSlots > 0
                                          ? 'در حال آپلود'
                                          : site.waitingCount > 0
                                            ? 'در صف انتظار'
                                            : 'آماده';
                                        const lastUploadLabel = site.lastUploadAt
                                          ? new Date(site.lastUploadAt).toLocaleTimeString('fa-IR')
                                          : 'ثبت نشده';

                                        return (
                                          <div key={site.siteKey} className="p-3 space-y-1.5">
                                            <div className="flex items-center justify-between gap-2">
                                              <div className="flex items-center gap-1.5 min-w-0">
                                                <span className="text-xs font-bold gc-admin-text truncate">{site.label}</span>
                                                <span className="text-[10px] font-mono gc-admin-muted" dir="ltr">
                                                  ({site.siteKey})
                                                </span>
                                              </div>
                                              <span
                                                className={`text-[11px] font-bold whitespace-nowrap ${
                                                  site.activeSlots > 0
                                                    ? 'gc-admin-accent-text'
                                                    : site.waitingCount > 0
                                                      ? 'text-amber-500'
                                                      : 'gc-admin-muted'
                                                }`}
                                              >
                                                {siteStatusText}
                                              </span>
                                            </div>
                                            <div className="flex items-center gap-2 text-[11px] gc-admin-muted tabular-nums flex-wrap">
                                              <span>
                                                اسلات فعال: <strong className="gc-admin-text font-mono">{site.activeSlots}</strong>
                                              </span>
                                              <span aria-hidden="true">·</span>
                                              <span>
                                                در صف: <strong className="gc-admin-text font-mono">{site.waitingCount}</strong>
                                              </span>
                                              <span aria-hidden="true">·</span>
                                              <span>
                                                کل آپلود: <strong className="gc-admin-text font-mono">{site.totalUploads}</strong>
                                              </span>
                                            </div>
                                            <div className="text-[10px] gc-admin-muted tabular-nums">
                                              آخرین آپلود: {lastUploadLabel}
                                            </div>
                                          </div>
                                        );
                                      })}
                                    </div>
                                  </div>
                                )}

                                {!remote.available && (
                                  <div className="gc-admin-notice p-2.5 rounded-xl text-[11px] flex items-start gap-2">
                                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                                    <div className="space-y-0.5">
                                      <div className="font-bold">
                                        وضعیت صف سراسری هاست دانلود دریافت نشد: {remote.error || 'اسکریپت قدیمی است'}
                                      </div>
                                      <div className="gc-admin-muted">
                                        برای فعال شدن محدودیت دقیق ۶ آپلود همزمان و تفکیک آمار دو سایت، کد جدید <span className="font-mono">upload.php</span> پایین را کپی و در روت هاست (<span className="font-mono">upc.geekclub.ir/upload.php</span>) قرار دهید و آدرس Endpoint بالا را روی <span className="font-mono">https://upc.geekclub.ir/upload.php</span> ذخیره کنید.
                                      </div>
                                    </div>
                                  </div>
                                )}

                                {local.activeItems.length > 0 && (
                                  <div className="space-y-1.5">
                                    <span className="text-[11px] font-bold gc-admin-muted block">در حال آپلود از سرور گیک کلاب:</span>
                                    <div className="border gc-admin-divider rounded-xl divide-y gc-admin-divider">
                                      {local.activeItems.map((item) => (
                                        <div key={item.id} className="px-3 py-2 flex items-center justify-between gap-2 text-[11px]">
                                          <div className="flex items-center gap-2 min-w-0">
                                            <span className="px-2 py-0.5 rounded-md text-[10px] font-bold gc-admin-notice-accent whitespace-nowrap">
                                              {item.kind === 'video' ? 'ویدیو' : 'تصویر'}
                                            </span>
                                            <span className="font-mono truncate gc-admin-text" dir="ltr">{item.filename}</span>
                                          </div>
                                          <span className="font-mono text-[10px] gc-admin-muted shrink-0 tabular-nums" dir="ltr">
                                            {item.folder}
                                          </span>
                                        </div>
                                      ))}
                                    </div>
                                  </div>
                                )}

                                <div className="space-y-1.5">
                                  <span className="text-[11px] font-bold gc-admin-muted block">آخرین انتقال‌های سرور به CDN:</span>
                                  {local.recentTransfers.length === 0 ? (
                                    <div className="border gc-admin-divider rounded-xl px-3 py-3 text-[11px] gc-admin-muted text-center">
                                      هنوز انتقال سرور به هاست دانلود در این نشست ثبت نشده است.
                                    </div>
                                  ) : (
                                    <div className="border gc-admin-divider rounded-xl overflow-x-auto">
                                      <table className="w-full text-right text-[11px]">
                                        <thead>
                                          <tr className="border-b gc-admin-divider gc-admin-muted">
                                            <th className="px-3 py-2 font-bold">فایل</th>
                                            <th className="px-3 py-2 font-bold">نوع</th>
                                            <th className="px-3 py-2 font-bold">وضعیت</th>
                                            <th className="px-3 py-2 font-bold">انتظار / مدت</th>
                                            <th className="px-3 py-2 font-bold">زمان</th>
                                          </tr>
                                        </thead>
                                        <tbody className="divide-y gc-admin-divider">
                                          {local.recentTransfers.slice(0, 6).map((tr) => (
                                            <tr key={tr.id}>
                                              <td className="px-3 py-2 font-mono max-w-[180px] truncate gc-admin-text" dir="ltr" title={tr.error || tr.url || tr.filename}>
                                                {tr.filename}
                                              </td>
                                              <td className="px-3 py-2 whitespace-nowrap gc-admin-muted">
                                                {tr.kind === 'video' ? 'ویدیو' : 'تصویر'}
                                              </td>
                                              <td className="px-3 py-2 whitespace-nowrap">
                                                <span
                                                  className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                                                    tr.status === 'success'
                                                      ? 'gc-admin-notice-accent'
                                                      : 'gc-admin-notice'
                                                  }`}
                                                >
                                                  {tr.status === 'success'
                                                    ? 'موفق'
                                                    : tr.status === 'retried'
                                                      ? `موفق (${tr.attempts} تلاش)`
                                                      : 'ناموفق'}
                                                </span>
                                              </td>
                                              <td className="px-3 py-2 font-mono tabular-nums whitespace-nowrap gc-admin-muted" dir="ltr">
                                                {(tr.waitedMs / 1000).toFixed(1)}s / {(tr.durationMs / 1000).toFixed(1)}s
                                              </td>
                                              <td className="px-3 py-2 tabular-nums whitespace-nowrap gc-admin-muted">
                                                {new Date(tr.finishedAt).toLocaleTimeString('fa-IR')}
                                              </td>
                                            </tr>
                                          ))}
                                        </tbody>
                                      </table>
                                    </div>
                                  )}
                                </div>
                              </>
                            );
                          })()}
                        </div>
                      ) : null}
                    </div>

                    {/* Migrate existing un-migrated images & videos to CDN */}
                    <div className="mt-4 pt-4 border-t gc-admin-divider space-y-3">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                        <div>
                          <h5 className="text-xs sm:text-sm font-bold gc-admin-text flex items-center gap-1.5">
                            <HardDrive className="w-4 h-4 gc-admin-accent-text shrink-0" />
                            <span>انتقال ویدیوها و تصاویر قدیمی به CDN اختصاصی</span>
                          </h5>
                          <p className="text-[11px] gc-admin-muted">
                            محتواهایی که هنوز لینک تلگرام، اینستاگرام یا مسیر موقت VPS دارند را به هاست دانلود منتقل می‌کند (در صورت خطای موقت CDN، نسخه روی VPS حفظ می‌شود).
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={handleStartImageMigration}
                          disabled={isMigratingImages}
                          className="gc-admin-primary-btn px-3.5 py-2 font-bold text-xs rounded-xl flex items-center gap-1.5 transition cursor-pointer shrink-0 disabled:opacity-60 whitespace-nowrap"
                        >
                          <RefreshCw className={`w-3.5 h-3.5 ${isMigratingImages ? 'animate-spin' : ''}`} />
                          <span>{isMigratingImages ? 'در حال انتقال...' : 'انتقال رسانه‌های قدیمی به CDN'}</span>
                        </button>
                      </div>

                      {migrationStatus && migrationStatus.total > 0 && (
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between text-[11px] gc-admin-muted">
                            <span className="truncate max-w-[70%]">{migrationStatus.currentTitle}</span>
                            <span className="font-mono tabular-nums">
                              {migrationStatus.current} / {migrationStatus.total}
                            </span>
                          </div>
                          <div className="w-full h-1.5 rounded-full overflow-hidden bg-black/10 dark:bg-white/10">
                            <div
                              className="h-full bg-emerald-500 transition-all duration-300"
                              style={{ width: `${Math.min(100, Math.round((migrationStatus.current / Math.max(1, migrationStatus.total)) * 100))}%` }}
                            />
                          </div>
                        </div>
                      )}

                      {migrationLogs.length > 0 && (
                        <div className="border gc-admin-divider rounded-xl p-2.5 max-h-40 overflow-y-auto space-y-1 text-[11px] gc-admin-muted">
                          {migrationLogs.slice(0, 40).map((logLine, logIdx) => (
                            <div key={logIdx} className="leading-relaxed">
                              {logLine}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* PHP script code viewing and copying section */}
                    <div className="mt-4 pt-4 border-t gc-admin-divider space-y-3">
                      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                        <div>
                          <h5 className="text-xs sm:text-sm font-bold gc-admin-text flex items-center gap-1.5">
                            <Code className="w-4 h-4 gc-admin-accent-text" />
                            محتوای کدهای فایل upload.php (مجهز به صف ۶ تایی و توکن مجزا برای روت upc.geekclub.ir/upload.php)
                          </h5>
                          <p className="text-[11px] gc-admin-muted">ابتدا دکمه تولید توکن‌های پیچیده را بزنید، تنظیمات CDN بالا را ذخیره کنید و سپس کد زیر را در <span className="font-mono">upc.geekclub.ir/upload.php</span> قرار دهید.</p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0 flex-wrap">
                          <button
                            type="button"
                            onClick={handleGenerateComplexTokens}
                            className="gc-admin-subtle-btn px-3 py-2 font-bold text-xs rounded-xl flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap"
                          >
                            <Key className="w-3.5 h-3.5 gc-admin-accent-text" />
                            <span>تولید توکن‌های پیچیده جدید</span>
                          </button>
                          <button
                            type="button"
                            onClick={handleCopyPhpCode}
                            className="gc-admin-subtle-btn px-3.5 py-2 font-bold text-xs rounded-xl flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap"
                          >
                            {isPhpCodeCopied ? <Check className="w-3.5 h-3.5 gc-admin-accent-text" /> : <Copy className="w-3.5 h-3.5" />}
                            <span>{isPhpCodeCopied ? 'کپی شد!' : 'کپی کل کد PHP'}</span>
                          </button>
                        </div>
                      </div>

                      {(cdnToken.trim() || forumToken.trim()) && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 border gc-admin-divider rounded-xl divide-y sm:divide-y-0 sm:divide-x sm:divide-x-reverse gc-admin-divider text-[11px]">
                          <div className="p-2.5 flex items-center justify-between gap-2 min-w-0">
                            <div className="min-w-0">
                              <span className="gc-admin-muted block text-[10px]">توکن geekclub.ir (تنظیم‌شده در فیلد بالا):</span>
                              <span className="font-mono gc-admin-text truncate block" dir="ltr">
                                {cdnToken.trim() || 'تنظیم نشده'}
                              </span>
                            </div>
                            {cdnToken.trim() && (
                              <button
                                type="button"
                                onClick={() => handleCopySiteToken('geekclub', cdnToken)}
                                className="gc-admin-subtle-btn px-2.5 py-1 rounded-lg text-[10px] font-bold shrink-0 cursor-pointer whitespace-nowrap"
                              >
                                {copiedTokenKey === 'geekclub' ? 'کپی شد' : 'کپی'}
                              </button>
                            )}
                          </div>
                          <div className="p-2.5 flex items-center justify-between gap-2 min-w-0">
                            <div className="min-w-0">
                              <span className="gc-admin-muted block text-[10px]">توکن forum.geekclub.ir (برای تنظیمات انجمن):</span>
                              <span className="font-mono gc-admin-text truncate block" dir="ltr">
                                {forumToken.trim() || 'برای ساخت روی دکمه تولید کلیک کنید'}
                              </span>
                            </div>
                            {forumToken.trim() && (
                              <button
                                type="button"
                                onClick={() => handleCopySiteToken('forum', forumToken)}
                                className="gc-admin-subtle-btn px-2.5 py-1 rounded-lg text-[10px] font-bold shrink-0 cursor-pointer whitespace-nowrap"
                              >
                                {copiedTokenKey === 'forum' ? 'کپی شد' : 'کپی'}
                              </button>
                            )}
                          </div>
                        </div>
                      )}

                      <div className="relative">
                        <textarea
                          readOnly
                          value={renderedPhpCdnScript}
                          className="gc-admin-code-box w-full h-52 border font-mono text-[11px] p-3.5 rounded-xl outline-none select-all resize-y"
                          onClick={(e) => (e.target as HTMLTextAreaElement).select()}
                        />
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Typography & Component Style Management Tab */}
            {activeTab === 'typography' && (
              <AdminTypographyTab
                siteSettings={siteSettings}
                onUpdateSiteSettings={onUpdateSiteSettings}
              />
            )}

            {/* RSS Feed Reader Tab */}
            {activeTab === 'rss' && (() => {
              const origin = typeof window !== 'undefined' ? window.location.origin : 'https://geekclub.ir';
              const getRssFeedUrl = (filter: string) => {
                const secretKey = 'key=YOUR_RSS_FEED_KEY';
                if (filter === 'all') return `${origin}/api/rss?${secretKey}`;
                if (filter.startsWith('platform:')) {
                  return `${origin}/api/rss?platform=${filter.replace('platform:', '')}&${secretKey}`;
                }
                if (filter.startsWith('category:')) {
                  return `${origin}/api/rss?category=${filter.replace('category:', '')}&${secretKey}`;
                }
                return `${origin}/api/rss?${secretKey}`;
              };
              const activeRssUrl = getRssFeedUrl(rssSelectedFilter);
              const handleCopyRss = (url: string, key: string) => {
                if (navigator.clipboard) {
                  navigator.clipboard.writeText(url);
                  setRssCopiedKey(key);
                  setTimeout(() => setRssCopiedKey(null), 2500);
                }
              };
              const rssFeeds = [
                { id: 'all', label: 'تمامی محتواها (جامع)', icon: <Rss className="w-4 h-4 shrink-0" /> },
                { id: 'platform:youtube', label: 'ویدیوهای یوتیوب', icon: <Youtube className="w-4 h-4 shrink-0" /> },
                { id: 'platform:instagram', label: 'محتوای اینستاگرام', icon: <Instagram className="w-4 h-4 shrink-0" /> },
                { id: 'platform:aparat', label: 'ویدیوهای آپارات', icon: <Video className="w-4 h-4 shrink-0" /> },
                { id: 'platform:article', label: 'مقالات وب', icon: <Newspaper className="w-4 h-4 shrink-0" /> },
                { id: 'category:ai', label: 'هوش مصنوعی', icon: <Sparkles className="w-4 h-4 shrink-0" /> },
                { id: 'category:programming', label: 'برنامه‌نویسی', icon: <Compass className="w-4 h-4 shrink-0" /> }
              ];

              return (
                <div className="w-full space-y-6">
                  <div className="gc-admin-card p-6 rounded-2xl space-y-5">
                    <div className="gc-admin-divider flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 border-b pb-4">
                      <div className="flex items-center gap-3.5">
                        <div className="gc-admin-icon-accent w-12 h-12 rounded-2xl flex items-center justify-center shrink-0">
                          <Rss className="w-6 h-6" />
                        </div>
                        <div>
                          <div className="flex items-center gap-2 flex-wrap">
                            <h4 className="text-base sm:text-lg font-black gc-admin-text">
                              فید هوشمند RSS گیک‌کلاب
                            </h4>
                            <span className="gc-admin-badge-accent text-[10px] font-bold px-2.5 py-0.5 rounded-full">
                              RSS 2.0
                            </span>
                          </div>
                          <p className="text-xs gc-admin-muted mt-1">
                            دریافت جدیدترین ویدیوها و مقالات در نرم‌افزارهای خبرخوان، تلگرام و ایمیل
                          </p>
                        </div>
                      </div>
                    </div>

                    {/* Direct Feed URL Card */}
                    <div className="gc-admin-inset p-4 rounded-xl space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold gc-admin-text flex items-center gap-1.5">
                          <Rss className="w-4 h-4 gc-admin-accent-text" />
                          <span>آدرس مستقیم فید (برای نرم‌افزار خبرخوان شما):</span>
                        </span>
                        <span className="gc-admin-meta-badge text-[10px] font-mono px-2 py-0.5 rounded-md">
                          XML Feed
                        </span>
                      </div>

                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          id="adminRssUrlInput"
                          readOnly
                          value={activeRssUrl}
                          className="gc-admin-input flex-1 border rounded-xl px-3.5 py-2 text-xs font-mono dir-ltr text-left outline-none select-all"
                        />
                        <button
                          type="button"
                          onClick={() => handleCopyRss(activeRssUrl, 'main')}
                          className="gc-admin-primary-btn px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer shrink-0"
                        >
                          {rssCopiedKey === 'main' ? (
                            <>
                              <Check className="w-3.5 h-3.5" />
                              <span>کپی شد!</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5" />
                              <span>کپی لینک</span>
                            </>
                          )}
                        </button>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <a
                          href={activeRssUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="gc-admin-subtle-btn px-3 py-1.5 rounded-xl text-xs font-medium flex items-center gap-1.5 transition"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          <span>مشاهده فایل خام XML فید</span>
                        </a>
                        <a
                          href={`https://feedly.com/i/subscription/feed/${encodeURIComponent(activeRssUrl)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="gc-admin-subtle-btn px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition"
                        >
                          <span>اشتراک در Feedly</span>
                        </a>
                        <a
                          href={`https://www.inoreader.com/?add_feed=${encodeURIComponent(activeRssUrl)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="gc-admin-subtle-btn px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition"
                        >
                          <span>اشتراک در Inoreader</span>
                        </a>
                      </div>
                    </div>

                    {/* Categorized Feeds */}
                    <div className="space-y-3">
                      <h5 className="text-xs font-bold gc-admin-text flex items-center gap-1.5">
                        <Filter className="w-3.5 h-3.5 gc-admin-accent-text" />
                        <span>فیدهای تخصصی و دسته‌بندی‌شده:</span>
                      </h5>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        {rssFeeds.map((feed) => {
                          const url = getRssFeedUrl(feed.id);
                          const isSelected = rssSelectedFilter === feed.id;
                          return (
                            <div
                              key={feed.id}
                              onClick={() => setRssSelectedFilter(feed.id)}
                              className={`p-3 rounded-xl transition cursor-pointer flex items-center justify-between gap-2 border ${
                                isSelected ? 'gc-admin-card-highlight' : 'gc-admin-inset'
                              }`}
                            >
                              <div className="flex items-center gap-2 truncate">
                                <span className="gc-admin-accent-text shrink-0">{feed.icon}</span>
                                <span className="text-xs font-semibold gc-admin-text truncate">{feed.label}</span>
                              </div>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleCopyRss(url, feed.id);
                                }}
                                className="gc-admin-subtle-btn p-1.5 rounded-lg cursor-pointer shrink-0"
                                title="کپی آدرس فید"
                              >
                                {rssCopiedKey === feed.id ? (
                                  <Check className="w-3.5 h-3.5 gc-admin-accent-text" />
                                ) : (
                                  <Copy className="w-3.5 h-3.5" />
                                )}
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    {/* Usage Guide */}
                    <div className="gc-admin-notice-accent p-4 rounded-xl space-y-1.5 text-xs">
                      <h6 className="font-bold gc-admin-text">چگونه از این فید استفاده کنم؟</h6>
                      <p className="gc-admin-muted leading-relaxed">
                        آدرس فید بالا را کپی کرده و در نرم‌افزارهای خبرخوان محبوب نظیر Feedly، Inoreader، NetNewsWire یا ربات‌های تلگرامی فوروارد فید (مانند @FeedManBot) وارد نمایید تا به محض اشتراک‌گذاری هر محتوا یا ویدیوی جدید در گیک‌کلاب، مطلع شوید.
                      </p>
                    </div>
                  </div>
                </div>
              );
            })()}

            {/* Composio Instagram Tab */}
            {activeTab === 'composio' && (
              <div className="w-full space-y-6">
                <div className="gc-admin-card p-6 rounded-2xl space-y-4">
                  <div className="gc-admin-divider flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 border-b pb-4">
                    <div className="flex items-center gap-3.5">
                      <div className="gc-admin-icon-accent w-12 h-12 rounded-2xl flex items-center justify-center shrink-0">
                        <Instagram className="w-6 h-6" />
                      </div>
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <h4 className="text-base sm:text-lg font-black gc-admin-text">
                            اتصال اینستاگرام به وب‌سایت با Composio.dev
                          </h4>
                          <span id="composio-status-badge" className="composio-status-badge gc-admin-badge-accent text-[11px] font-bold px-3 py-1 rounded-full flex items-center gap-1.5">
                            <span className="w-2 h-2 rounded-full bg-white" />
                            اتصال فعال
                          </span>
                        </div>
                        <p className="text-xs gc-admin-muted mt-1">
                          استخراج خودکار پُست‌ها، ویدیوها و ریلزهای اکانت <strong className="gc-admin-accent-text dir-ltr font-mono">@esmaeelgray</strong> و انتشار مستقیم تحت پروفایل ادمین سایت
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <a
                        href="https://app.composio.dev/apps/instagram"
                        target="_blank"
                        rel="noopener noreferrer"
                        id="composio-oauth-link-btn"
                        className="composio-oauth-link-btn gc-admin-secondary-btn px-4 py-2.5 font-bold text-xs rounded-xl flex items-center gap-2 transition active:scale-95 shrink-0"
                        title="باز کردن صفحه اتصال اکانت اینستاگرام در پنل کاربری Composio"
                      >
                        <ExternalLink className="w-4 h-4" />
                        <span>ورود به پنل Composio جهت اتصال حساب ←</span>
                      </a>

                      <button
                        type="button"
                        id="composio-sync-now-btn"
                        onClick={handleRunComposioSyncNow}
                        disabled={isRunningComposioSync}
                        className="composio-sync-now-btn gc-admin-primary-btn px-5 py-2.5 disabled:opacity-50 font-black text-xs rounded-xl flex items-center gap-2 transition active:scale-95 cursor-pointer shrink-0"
                      >
                        <RefreshCw className={`w-4 h-4 ${isRunningComposioSync ? 'animate-spin' : ''}`} />
                        <span>{isRunningComposioSync ? 'در حال همگام‌سازی...' : 'همگام‌سازی و انتشار فوری'}</span>
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2">
                    <div className="gc-admin-inset p-3.5 rounded-xl space-y-1">
                      <span className="text-[11px] gc-admin-muted">حساب هدف اینستاگرام</span>
                      <div className="text-sm font-bold gc-admin-accent-text font-mono">@esmaeelgray</div>
                    </div>
                    <div className="gc-admin-inset p-3.5 rounded-xl space-y-1">
                      <span className="text-[11px] gc-admin-muted">تعداد مطالب همگام‌شده</span>
                      <div className="text-sm font-bold gc-admin-accent-text font-mono">
                        {composioStatus?.syncedCount || siteSettings.composioSyncedCount || 0} پست
                      </div>
                    </div>
                    <div className="gc-admin-inset p-3.5 rounded-xl space-y-1">
                      <span className="text-[11px] gc-admin-muted">آخرین همگام‌سازی</span>
                      <div className="text-xs font-bold gc-admin-text">
                        {composioStatus?.lastSyncAt || siteSettings.composioLastSyncAt ? new Date(composioStatus?.lastSyncAt || siteSettings.composioLastSyncAt).toLocaleTimeString('fa-IR') : 'به زودی'}
                      </div>
                    </div>
                  </div>

                  {composioSyncResult && (
                    <div className={`composio-result-box p-4 rounded-xl text-xs font-bold flex items-center justify-between gap-3 ${
                      composioSyncResult.success
                        ? 'gc-admin-notice-accent'
                        : 'gc-admin-notice'
                    }`}>
                      <span>{composioSyncResult.message}</span>
                      {composioSyncResult.count !== undefined && composioSyncResult.count > 0 && (
                        <span className="gc-admin-badge-accent px-2.5 py-1 rounded-lg font-black">
                          +{composioSyncResult.count} پست جدید منتشر شد
                        </span>
                      )}
                    </div>
                  )}
                </div>

                <div className="gc-admin-card p-6 rounded-2xl space-y-5">
                  <div className="gc-admin-divider flex items-center gap-2.5 border-b pb-3">
                    <Settings className="w-5 h-5 gc-admin-accent-text" />
                    <h5 className="text-sm font-bold gc-admin-text">تنظیمات کلید API و اتصال Composio.dev</h5>
                  </div>

                  <div className="space-y-4">
                    <div className="space-y-1.5">
                      <label className="text-xs font-bold gc-admin-text block">
                        کلید API اختصاصی Composio (Composio API Key):
                      </label>
                      <input
                        type="password"
                        id="composio-api-key-input"
                        value={composioApiKey}
                        onChange={(e) => setComposioApiKey(e.target.value)}
                        placeholder="اختیاری - کلید API پلتفرم composio.dev را وارد کنید"
                        className="composio-api-key-input gc-admin-input w-full border rounded-xl px-3.5 py-2.5 text-xs font-mono outline-none"
                      />
                      <p className="text-[11px] gc-admin-muted">
                        در صورت پر بودن، اکشن‌های پلتفرم Composio مستقیم فراخوانی می‌شوند. سرور از موتور چندلایه‌ای پشتیبان نیز جهت تضمین استخراج محتوای اینستاگرام استفاده می‌کند.
                      </p>
                    </div>

                    <div className="gc-admin-divider grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t">
                      <div className="space-y-1.5">
                        <label className="text-xs font-bold gc-admin-text block">
                          اکانت دریافت‌کننده دایرکت متصل به پروژه (گیرنده):
                        </label>
                        <div className="flex items-center dir-ltr">
                          <span className="gc-admin-input-addon px-3 py-2.5 border border-r-0 rounded-l-xl text-xs font-mono font-bold">
                            @
                          </span>
                          <input
                            type="text"
                            id="composio-bot-account-input"
                            value={composioBotAccount}
                            onChange={(e) => setComposioBotAccount(e.target.value)}
                            placeholder="geekclub.ir__"
                            className="composio-bot-account-input gc-admin-input w-full border font-bold rounded-r-xl px-3.5 py-2.5 text-xs font-mono outline-none"
                          />
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <label className="text-xs font-bold gc-admin-text block">
                          اکانت ارسال‌کننده مجاز محتوا (فرستنده دایرکت):
                        </label>
                        <div className="flex items-center dir-ltr">
                          <span className="gc-admin-input-addon px-3 py-2.5 border border-r-0 rounded-l-xl text-xs font-mono font-bold">
                            @
                          </span>
                          <input
                            type="text"
                            id="composio-sender-account-input"
                            value={composioSenderAccount}
                            onChange={(e) => setComposioSenderAccount(e.target.value)}
                            placeholder="esmaeelgray"
                            className="composio-sender-account-input gc-admin-input w-full border font-bold rounded-r-xl px-3.5 py-2.5 text-xs font-mono outline-none"
                          />
                        </div>
                      </div>
                    </div>

                    <div className="gc-admin-inset p-4 rounded-xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                      <div>
                        <span className="text-xs font-bold gc-admin-text flex items-center gap-1.5">
                          <MessageSquare className="w-4 h-4 gc-admin-accent-text" />
                          پردازش و انتشار مستقیم پیام‌های دایرکت
                        </span>
                        <p className="text-[11px] gc-admin-muted mt-0.5">
                          هر زمان با اکانت <strong className="gc-admin-accent-text font-mono">@{composioSenderAccount}</strong> محتوایی را به دایرکت اکانت <strong className="gc-admin-accent-text font-mono">@{composioBotAccount}</strong> ارسال کردید، با کلیک بر روی این دکمه یا از طریق وب‌هوک لحظه‌ای، در سایت منتشر می‌شود.
                        </p>
                      </div>

                      <button
                        type="button"
                        id="composio-sync-dms-btn"
                        onClick={handleRunComposioDMSyncNow}
                        disabled={isRunningDMSync}
                        className="composio-sync-dms-btn gc-admin-primary-btn px-4 py-2.5 disabled:opacity-50 font-bold text-xs rounded-xl flex items-center gap-2 transition active:scale-95 cursor-pointer shrink-0"
                      >
                        <RefreshCw className={`w-4 h-4 ${isRunningDMSync ? 'animate-spin' : ''}`} />
                        <span>{isRunningDMSync ? 'در حال بررسی دایرکت...' : 'استخراج دایرکت‌های جدید'}</span>
                      </button>
                    </div>

                    {/* Direct URL Input for instant DM link publishing */}
                    <div className="gc-admin-inset p-4 rounded-xl space-y-2">
                      <label className="text-xs font-bold gc-admin-text block">
                        ثبت و انتشار فوری لینک پست/ریلز ارسال‌شده در دایرکت:
                      </label>
                      <div className="flex flex-col sm:flex-row items-center gap-2">
                        <input
                          type="text"
                          id="composio-direct-url-input"
                          value={composioDirectUrl}
                          onChange={(e) => setComposioDirectUrl(e.target.value)}
                          placeholder="https://www.instagram.com/reel/... یا https://www.instagram.com/p/..."
                          className="composio-direct-url-input gc-admin-input flex-1 w-full border rounded-xl px-3.5 py-2 text-xs font-mono outline-none"
                        />
                        <button
                          type="button"
                          id="composio-publish-direct-btn"
                          onClick={handlePublishDirectUrl}
                          disabled={isPublishingDirect || !composioDirectUrl.trim()}
                          className="composio-publish-direct-btn gc-admin-primary-btn px-4 py-2 disabled:opacity-50 font-bold text-xs rounded-xl flex items-center gap-1.5 transition active:scale-95 cursor-pointer whitespace-nowrap"
                        >
                          <Send className="w-3.5 h-3.5" />
                          <span>{isPublishingDirect ? 'در حال انتشار...' : 'انتشار مستقیم در سایت'}</span>
                        </button>
                      </div>
                    </div>

                    <div className="gc-admin-inset p-4 rounded-xl flex items-center justify-between gap-4">
                      <div>
                        <span className="text-xs font-bold gc-admin-text block">
                          فعال‌سازی همگام‌سازی خودکار و پس‌زمینه
                        </span>
                        <p className="text-[11px] gc-admin-muted mt-0.5">
                          بررسی دوره‌ای سرور برای استخراج و انتشار پست‌های جدید اکانت @{composioSenderAccount} به محض ارسال دایرکت
                        </p>
                      </div>

                      <button
                        type="button"
                        id="composio-sync-toggle"
                        onClick={() => setComposioAutoSync(!composioAutoSync)}
                        className={`composio-sync-toggle p-1 text-2xl transition cursor-pointer ${
                          composioAutoSync ? 'gc-admin-toggle-on' : 'gc-admin-toggle-off'
                        }`}
                      >
                        {composioAutoSync ? <ToggleRight className="w-9 h-9" /> : <ToggleLeft className="w-9 h-9" />}
                      </button>
                    </div>

                    {/* Webhook Configuration & Auto-Registration Card */}
                    <div id="composio-webhook-card" className="composio-webhook-card gc-admin-inset p-5 rounded-xl space-y-3.5">
                      <div className="gc-admin-divider flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 border-b pb-3">
                        <div>
                          <div className="flex items-center gap-2">
                            <h6 className="text-xs font-bold gc-admin-text flex items-center gap-1.5">
                              <Zap className="w-4 h-4 gc-admin-accent-text" />
                              آدرس وب‌هوک اختصاصی دریافت پیام‌های دایرکت (Webhook Callback URL)
                            </h6>
                          </div>
                          <p className="text-[11px] gc-admin-muted mt-0.5">
                            ارسال لحظه‌ای رویدادهای دایرکت از Composio به سرور سایت جهت انتشار فوری
                          </p>
                        </div>

                        <button
                          type="button"
                          id="composio-register-webhook-btn"
                          onClick={handleRegisterComposioWebhook}
                          disabled={isRegisteringWebhook}
                          className="composio-register-webhook-btn gc-admin-primary-btn px-4 py-2 disabled:opacity-50 font-bold text-xs rounded-xl flex items-center gap-2 transition active:scale-95 cursor-pointer shrink-0"
                          title="ثبت خودکار وب‌هوک در API پلتفرم Composio"
                        >
                          <Zap className={`w-3.5 h-3.5 ${isRegisteringWebhook ? 'animate-bounce' : ''}`} />
                          <span>{isRegisteringWebhook ? 'در حال ثبت در API...' : 'ثبت و فعال‌سازی خودکار وب‌هوک'}</span>
                        </button>
                      </div>

                      <div id="composio-callback-url-box" className="composio-callback-url-box gc-admin-code-box flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2 p-2.5 rounded-xl">
                        <code className="text-xs font-mono gc-admin-accent-text font-bold dir-ltr break-all px-2">
                          https://geekclub.ir/api/composio/webhook
                        </code>

                        <button
                          type="button"
                          id="composio-copy-webhook-url-btn"
                          onClick={() => {
                            navigator.clipboard.writeText('https://geekclub.ir/api/composio/webhook');
                            setCopiedWebhookUrl(true);
                            setTimeout(() => setCopiedWebhookUrl(false), 2000);
                          }}
                          className="composio-copy-webhook-url-btn gc-admin-subtle-btn px-3 py-1.5 text-xs font-bold rounded-lg flex items-center justify-center gap-1.5 transition active:scale-95 shrink-0"
                        >
                          {copiedWebhookUrl ? (
                            <>
                              <Check className="w-3.5 h-3.5 gc-admin-accent-text" />
                              <span className="gc-admin-accent-text">کپی شد</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5" />
                              <span>کپی آدرس وب‌هوک</span>
                            </>
                          )}
                        </button>
                      </div>

                      {webhookRegisterMsg && (
                        <div className={`p-3 rounded-xl text-xs font-bold ${
                          webhookRegisterMsg.success
                            ? 'gc-admin-notice-accent'
                            : 'gc-admin-notice'
                        }`}>
                          {webhookRegisterMsg.text}
                        </div>
                      )}

                      <div className="text-[11px] gc-admin-muted space-y-1 pt-1">
                        <p>💡 <strong className="gc-admin-text">راهنمای ثبت دستی در داشبورد Composio:</strong></p>
                        <ol className="list-decimal list-inside space-y-0.5 gc-admin-muted pr-1">
                          <li>وارد داشبورد Composio شده و به بخش <strong className="gc-admin-text">Triggers</strong> بروید.</li>
                          <li>اپلیکیشن <strong className="gc-admin-text">Instagram</strong> و اکانت متصل <strong className="gc-admin-accent-text font-mono">@{composioBotAccount}</strong> را انتخاب کنید.</li>
                          <li>تریگر <strong className="gc-admin-text">New Direct Message</strong> را انتخاب کرده و آدرس <strong className="gc-admin-text">Webhook URL</strong> فوق را جای‌گذاری کنید.</li>
                        </ol>
                      </div>
                    </div>

                    {/* Composio Instagram Direct DM Debugger Card */}
                    <div id="composio-debug-card" className="composio-debug-card gc-admin-inset p-6 rounded-2xl space-y-5">
                      <div className="gc-admin-divider flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 border-b pb-4">
                        <div className="flex items-center gap-3">
                          <div className="gc-admin-icon-surface w-10 h-10 rounded-xl flex items-center justify-center shrink-0">
                            <Bug className="w-5 h-5 gc-admin-accent-text" />
                          </div>
                          <div>
                            <h5 className="text-sm font-bold gc-admin-text flex items-center gap-2">
                              بخش عیب‌یابی موقت و تست دسترسی دایرکت‌ها (Composio Debugger)
                            </h5>
                            <p className="text-[11px] gc-admin-muted mt-0.5">
                              ارزیابی زنده اتصال API، استعلام سلامت وب‌هوک و نمایش آخرین لینک‌های استخراج‌شده از دایرکت
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            id="composio-clear-debug-logs-btn"
                            onClick={() => setComposioDebugData(null)}
                            disabled={!composioDebugData}
                            className="composio-clear-debug-logs-btn gc-admin-subtle-btn px-3 py-2 disabled:opacity-40 font-bold text-xs rounded-xl transition active:scale-95 cursor-pointer"
                          >
                            پاکسازی گزارش
                          </button>

                          <button
                            type="button"
                            id="composio-debug-test-btn"
                            onClick={handleRunComposioDebug}
                            disabled={isRunningComposioDebug}
                            className="composio-debug-test-btn gc-admin-primary-btn px-4 py-2 disabled:opacity-50 font-black text-xs rounded-xl flex items-center gap-2 transition active:scale-95 cursor-pointer"
                          >
                            <RefreshCw className={`w-3.5 h-3.5 ${isRunningComposioDebug ? 'animate-spin' : ''}`} />
                            <span>{isRunningComposioDebug ? 'در حال تست اتصال...' : 'تست هوشمند اتصال و دریافت دایرکت‌ها'}</span>
                          </button>
                        </div>
                      </div>

                      {/* Debug Status Badges */}
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div className="composio-debug-status-badge gc-admin-code-box p-3 rounded-xl flex items-center justify-between">
                          <span className="text-xs gc-admin-muted font-medium">کلید API کامپوزیو:</span>
                          <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${
                            composioApiKey ? 'gc-admin-badge-accent' : 'gc-admin-meta-badge'
                          }`}>
                            {composioApiKey ? 'تنظیم شده' : 'ثبت نشده'}
                          </span>
                        </div>

                        <div className="composio-debug-status-badge gc-admin-code-box p-3 rounded-xl flex items-center justify-between">
                          <span className="text-xs gc-admin-muted font-medium">لینک‌های دایرکت دریافت‌شده:</span>
                          <span className="gc-admin-badge-accent text-xs font-bold font-mono px-2 py-0.5 rounded-full">
                            {composioDebugData ? composioDebugData.totalReceivedDms : (contents.filter(c => Array.isArray(c.tags) && c.tags.includes('دایرکت')).length)} لینک
                          </span>
                        </div>

                        <div className="composio-debug-status-badge gc-admin-code-box p-3 rounded-xl flex items-center justify-between">
                          <span className="text-xs gc-admin-muted font-medium">آدرس Callback وب‌هوک:</span>
                          <span className="text-[11px] font-mono gc-admin-accent-text truncate max-w-[140px]" title="https://geekclub.ir/api/composio/webhook">
                            /api/composio/webhook
                          </span>
                        </div>
                      </div>

                      {/* Received Instagram DM Links List */}
                      <div className="space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold gc-admin-text flex items-center gap-1.5">
                            <ExternalLink className="w-3.5 h-3.5 gc-admin-accent-text" />
                            فهرست لینک‌های استخراج و ثبت شده اخیر از دایرکت:
                          </span>
                          <span className="text-[11px] gc-admin-muted">
                            فرستنده: <strong className="gc-admin-accent-text font-mono">@{composioSenderAccount}</strong> → گیرنده: <strong className="gc-admin-accent-text font-mono">@{composioBotAccount}</strong>
                          </span>
                        </div>

                        <div id="composio-debug-links-list" className="composio-debug-links-list gc-admin-code-box max-h-48 overflow-y-auto space-y-2 p-3 rounded-xl">
                          {(() => {
                            const list = composioDebugData?.receivedLinks || (contents.filter(c => (Array.isArray(c.tags) && c.tags.includes('دایرکت')) || (typeof c.id === 'string' && c.id.includes('composio-dm'))));
                            if (!list || list.length === 0) {
                              return (
                                <div className="text-center py-6 text-xs gc-admin-muted">
                                  هنوز هیچ پیامی حاوی لینک اینستاگرام به دایرکت ارسال یا استخراج نشده است.
                                </div>
                              );
                            }
                            return list.map((item: any) => (
                              <div key={item.id} className="gc-admin-inset p-2.5 rounded-lg flex items-center justify-between gap-3 text-xs">
                                <div className="flex items-center gap-2.5 overflow-hidden">
                                  {item.thumbnail && (
                                    <img
                                      src={resolveCoverImageUrl(item.thumbnail, 'instagram', 'admin')}
                                      alt=""
                                      loading="lazy"
                                      decoding="async"
                                      className="gc-admin-thumb w-9 h-9 rounded-lg object-cover shrink-0"
                                      onError={(e) => handleImageError(e, getPlatformFallbackImage('instagram'), 'instagram')}
                                    />
                                  )}
                                  <div className="truncate">
                                    <h6 className="font-bold gc-admin-text truncate">{item.title}</h6>
                                    <a href={item.url} target="_blank" rel="noopener noreferrer" className="text-[11px] gc-admin-accent-text hover:underline font-mono truncate block dir-ltr">
                                      {item.url}
                                    </a>
                                  </div>
                                </div>
                                <div className="text-[10px] gc-admin-muted shrink-0 text-left">
                                  <div>{item.publishedAt || 'ثبت شده'}</div>
                                  <span className="gc-admin-badge-accent px-1.5 py-0.5 rounded font-bold inline-block mt-0.5">تایید شده</span>
                                </div>
                              </div>
                            ));
                          })()}
                        </div>
                      </div>

                      {/* Debugger Diagnostic Logs Viewer */}
                      {composioDebugData?.logs && (
                        <div className="space-y-2 pt-1">
                          <span className="text-xs font-bold gc-admin-text flex items-center gap-1.5">
                            <Terminal className="w-3.5 h-3.5 gc-admin-accent-text" />
                            گزارش زنده عیب‌یابی و پاسخ سرور (Diagnostic Terminal Logs):
                          </span>
                          <div id="composio-debug-logs-viewer" className="composio-debug-logs-viewer gc-admin-code-box p-3.5 rounded-xl font-mono text-[11px] max-h-40 overflow-y-auto space-y-1.5">
                            {composioDebugData.logs.map((log: any, idx: number) => (
                              <div key={idx} className={`flex items-start gap-2 ${
                                log.level === 'success'
                                  ? 'gc-admin-accent-text'
                                  : log.level === 'error' || log.level === 'warn'
                                  ? 'gc-admin-text font-bold'
                                  : 'gc-admin-text'
                              }`}>
                                <span className="gc-admin-muted shrink-0">[{log.time}]</span>
                                <span>{log.message}</span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="flex items-center justify-between pt-2">
                      <button
                        type="button"
                        id="composio-connect-btn"
                        onClick={handleSaveComposioSettings}
                        disabled={isSavingComposio}
                        className="composio-connect-btn gc-admin-primary-btn px-5 py-2.5 disabled:opacity-50 font-bold text-xs rounded-xl flex items-center gap-2 transition active:scale-95 cursor-pointer"
                      >
                        <Check className="w-4 h-4" />
                        <span>{isSavingComposio ? 'در حال ذخیره...' : 'ذخیره تنظیمات Composio'}</span>
                      </button>

                      {composioSaveMsg && (
                        <span className={`text-xs font-bold px-3 py-1.5 rounded-lg ${
                          composioSaveMsg.success ? 'gc-admin-notice-accent' : 'gc-admin-notice'
                        }`}>
                          {composioSaveMsg.text}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* 7. Feedback Tab */}
            {activeTab === 'feedback' && (
              <div className="space-y-4">
                <div className="flex items-center justify-between text-xs gc-admin-muted">
                  <span>پیام‌های دریافتی ({feedbackList.length})</span>
                  <select
                    value={feedbackStatusFilter}
                    onChange={(e) => setFeedbackStatusFilter(e.target.value)}
                    className="gc-admin-input px-2.5 py-1.5 rounded-xl border text-xs outline-none"
                  >
                    <option value="all">همه وضعیت‌ها</option>
                    <option value="pending">در انتظار بررسی</option>
                    <option value="reviewed">بررسی‌شده</option>
                    <option value="resolved">حل‌شده</option>
                  </select>
                </div>

                <div className="space-y-3">
                  {filteredFeedback.length === 0 ? (
                    <div className="gc-admin-card text-center py-12 gc-admin-muted rounded-2xl text-xs font-medium">
                      هیچ پیامی ثبت نشده است.
                    </div>
                  ) : (
                    filteredFeedback.map((fb) => (
                      <div key={fb.id} className="gc-admin-card p-4 rounded-2xl space-y-3">
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <div className="flex items-center gap-2">
                              <h5 className="text-sm font-bold gc-admin-text">{fb.title}</h5>
                              <span className="gc-admin-badge-accent text-[10px] font-bold px-2 py-0.5 rounded-full">
                                {fb.type === 'suggestion' ? 'پیشنهاد' : fb.type === 'critique' ? 'انتقاد' : 'گزارش'}
                              </span>
                            </div>
                            <div className="text-[11px] gc-admin-muted mt-1">
                              ارسال از: {fb.senderName} • {fb.createdAt}
                            </div>
                          </div>
                        </div>
                        <p className="gc-admin-inset p-3 rounded-xl text-xs gc-admin-text leading-relaxed whitespace-pre-line">
                          {fb.message}
                        </p>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            {/* 8. Broadcast Tab */}
            {activeTab === 'broadcast' && (
              <div className="w-full space-y-4">
                <div className="gc-admin-card p-4 rounded-2xl text-xs gc-admin-muted leading-relaxed">
                  این پیام به عنوان اعلان رسمی مدیریت مستقیماً در این‌باکس کاربران قرار خواهد گرفت.
                </div>

                {broadcastSent ? (
                  <div className="gc-admin-card p-8 rounded-2xl text-center space-y-2">
                    <CheckCircle2 className="w-8 h-8 gc-admin-accent-text mx-auto" />
                    <h4 className="font-bold gc-admin-text text-sm">پیام با موفقیت ارسال شد!</h4>
                  </div>
                ) : (
                  <form onSubmit={handleSendBroadcast} className="gc-admin-card p-5 rounded-2xl space-y-4">
                    <div>
                      <label className="block text-xs font-bold gc-admin-text mb-1.5">موضوع پیام *</label>
                      <input
                        type="text"
                        required
                        value={msgSubject}
                        onChange={(e) => setMsgSubject(e.target.value)}
                        placeholder="عنوان پیام..."
                        className="gc-admin-input w-full px-3.5 py-2.5 rounded-xl border text-xs focus:outline-none"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-bold gc-admin-text mb-1.5">متن پیام *</label>
                      <textarea
                        rows={5}
                        required
                        value={msgContent}
                        onChange={(e) => setMsgContent(e.target.value)}
                        placeholder="متن پیام رسمی..."
                        className="gc-admin-input w-full p-3.5 rounded-xl border text-xs focus:outline-none resize-none leading-relaxed"
                      />
                    </div>

                    <button
                      type="submit"
                      className="gc-admin-primary-btn w-full py-2.5 rounded-xl font-bold text-xs flex items-center justify-center gap-2 transition cursor-pointer active:scale-95"
                    >
                      <Send className="w-4 h-4" />
                      ارسال اعلان به کاربران
                    </button>
                  </form>
                )}
              </div>
            )}

          </div>
        </div>
      </div>
    </div>

    {/* Admin Content Edit & Ownership Transfer Modal */}
    {adminEditingItem && (
      <div
        id="admin-edit-content-dialog"
        className="gc-admin-modal-backdrop fixed inset-0 z-[70] flex items-center justify-center p-3 sm:p-5 backdrop-blur-md animate-in fade-in duration-150"
        onClick={() => !isSavingAdminEdit && setAdminEditingItem(null)}
      >
        <div
          className="gc-admin-edit-modal w-full max-w-2xl rounded-3xl flex flex-col max-h-[90vh] overflow-hidden"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="gc-admin-portal-header gc-admin-divider px-5 py-4 border-b flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="gc-admin-icon-surface w-9 h-9 rounded-xl flex items-center justify-center shrink-0">
                <UserCog className="w-4 h-4" />
              </div>
              <div>
                <h4 className="text-sm font-black gc-admin-text">ویرایش جزییات و انتقال مالکیت محتوا</h4>
                <p className="text-[11px] gc-admin-muted truncate max-w-xs sm:max-w-md">{adminEditingItem.title}</p>
              </div>
            </div>
            <button
              type="button"
              id="btn-close-admin-edit-dialog"
              disabled={isSavingAdminEdit}
              onClick={() => setAdminEditingItem(null)}
              className="gc-admin-secondary-btn w-8 h-8 rounded-xl flex items-center justify-center transition cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <form onSubmit={handleSaveAdminEdit} className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
            {adminEditError && (
              <div className="gc-admin-notice p-3 rounded-xl font-bold">
                {adminEditError}
              </div>
            )}

            {/* Ownership Transfer Card */}
            <div className="gc-admin-card-highlight p-3.5 rounded-2xl space-y-2">
              <label className="block font-bold gc-admin-accent-text flex items-center gap-1.5">
                <UserCog className="w-4 h-4" />
                انتقال مالکیت محتوا به کاربر دیگر:
              </label>
              <select
                id="adminEditOwnerTransferSelect"
                value={adminEditOwnerUid}
                onChange={(e) => setAdminEditOwnerUid(e.target.value)}
                className="gc-admin-input w-full px-3.5 py-2.5 rounded-xl border focus:outline-none"
              >
                <option value="">حفظ مالک فعلی ({adminEditingItem.sharedBy?.name || adminEditingItem.author.name})</option>
                {uniqueUsersList.map((u) => (
                  <option key={u.uid} value={u.uid}>
                    {u.displayName} (@{u.username}) — {u.email}
                  </option>
                ))}
              </select>
              <p className="text-[11px] gc-admin-muted">
                با انتخاب کاربر جدید، این محتوا و تمام امتیازات لایک و دیس‌لایک آن به حساب آن کاربر منتقل می‌شود.
              </p>
            </div>

            <div>
              <label className="block font-bold gc-admin-text mb-1.5">عنوان محتوا *</label>
              <input
                type="text"
                id="adminEditTitleInput"
                required
                value={adminEditTitle}
                onChange={(e) => setAdminEditTitle(e.target.value)}
                className="gc-admin-input w-full px-3.5 py-2.5 rounded-xl border focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block font-bold gc-admin-text mb-1.5">پلتفرم</label>
                <select
                  id="adminEditPlatformSelect"
                  value={adminEditPlatform}
                  onChange={(e) => setAdminEditPlatform(e.target.value as Platform)}
                  className="gc-admin-input w-full px-3 py-2.5 rounded-xl border focus:outline-none"
                >
                  <option value="youtube">یوتیوب</option>
                  <option value="instagram">اینستاگرام</option>
                  <option value="telegram">تلگرام</option>
                  <option value="aparat">آپارات</option>
                  <option value="article">مقاله / وب‌سایت</option>
                </select>
              </div>

              <div>
                <label className="block font-bold gc-admin-text mb-1.5">دسته‌بندی موضوعی</label>
                <select
                  id="adminEditCategorySelect"
                  value={adminEditCategory}
                  onChange={(e) => setAdminEditCategory(e.target.value as Category)}
                  className="gc-admin-input w-full px-3 py-2.5 rounded-xl border focus:outline-none"
                >
                  {SITE_CATEGORIES.filter((c) => c.id !== 'all').map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {cat.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-bold gc-admin-text mb-1.5">مدت زمان</label>
                <input
                  type="text"
                  id="adminEditDurationInput"
                  value={adminEditDuration}
                  onChange={(e) => setAdminEditDuration(e.target.value)}
                  className="gc-admin-input w-full px-3 py-2.5 rounded-xl border focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block font-bold gc-admin-text mb-1.5 flex items-center gap-1.5">
                <Link2 className="w-3.5 h-3.5 gc-admin-accent-text" />
                لینک اصلی منبع
              </label>
              <input
                type="url"
                id="adminEditUrlInput"
                value={adminEditUrl}
                onChange={(e) => setAdminEditUrl(e.target.value)}
                className="gc-admin-input w-full px-3.5 py-2.5 rounded-xl border font-mono dir-ltr text-left focus:outline-none"
              />
            </div>

            <div>
              <label className="block font-bold gc-admin-text mb-1.5">کپشن / توضیحات کامل</label>
              <textarea
                id="adminEditDescInput"
                rows={3}
                value={adminEditDesc}
                onChange={(e) => setAdminEditDesc(e.target.value)}
                className="gc-admin-input w-full px-3.5 py-2.5 rounded-xl border focus:outline-none resize-y leading-relaxed"
              />
            </div>

            {adminEditPlatform === 'article' && (
              <div>
                <label className="block font-bold gc-admin-text mb-1.5">متن کامل مقاله</label>
                <textarea
                  id="adminEditArticleContentInput"
                  rows={5}
                  value={adminEditArticleContent}
                  onChange={(e) => setAdminEditArticleContent(e.target.value)}
                  className="gc-admin-input w-full px-3.5 py-2.5 rounded-xl border focus:outline-none resize-y leading-relaxed"
                />
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block font-bold gc-admin-text mb-1.5">نام منبع / کانال</label>
                <input
                  type="text"
                  id="adminEditSourceNameInput"
                  value={adminEditSourceName}
                  onChange={(e) => setAdminEditSourceName(e.target.value)}
                  className="gc-admin-input w-full px-3.5 py-2.5 rounded-xl border focus:outline-none"
                />
              </div>

              <div>
                <label className="block font-bold gc-admin-text mb-1.5">آیدی منبع</label>
                <input
                  type="text"
                  id="adminEditSourceHandleInput"
                  value={adminEditSourceHandle}
                  onChange={(e) => setAdminEditSourceHandle(e.target.value)}
                  className="gc-admin-input w-full px-3.5 py-2.5 rounded-xl border font-mono dir-ltr text-left focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block font-bold gc-admin-text mb-1.5 flex items-center gap-1.5">
                <Tag className="w-3.5 h-3.5 gc-admin-accent-text" />
                برچسب‌ها (با ویرگول جدا کنید)
              </label>
              <input
                type="text"
                id="adminEditTagsInput"
                value={adminEditTags}
                onChange={(e) => setAdminEditTags(e.target.value)}
                className="gc-admin-input w-full px-3.5 py-2.5 rounded-xl border focus:outline-none"
              />
            </div>

            <ImageCDNUpload
              currentUrl={adminEditThumbnail}
              onUrlChange={(newUrl) => setAdminEditThumbnail(newUrl)}
              label="تصویر کاور محتوا"
              placeholder="https://..."
              folder="contents"
            />

            <div className="gc-admin-divider pt-2 flex items-center justify-end gap-2 border-t">
              <button
                type="button"
                id="btn-cancel-admin-edit"
                disabled={isSavingAdminEdit}
                onClick={() => setAdminEditingItem(null)}
                className="gc-admin-secondary-btn px-4 py-2 rounded-xl font-bold transition cursor-pointer"
              >
                انصراف
              </button>
              <button
                type="submit"
                id="btn-save-admin-edit"
                disabled={isSavingAdminEdit}
                className="gc-admin-primary-btn px-5 py-2 rounded-xl disabled:opacity-50 font-bold flex items-center gap-1.5 transition cursor-pointer"
              >
                <Save className="w-4 h-4" />
                <span>{isSavingAdminEdit ? 'در حال ذخیره...' : 'ذخیره تغییرات و مالکیت'}</span>
              </button>
            </div>
          </form>
        </div>
      </div>
    )}
  </div>
);
};

export default AdminPanelModal;