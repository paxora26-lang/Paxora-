export interface EntityRecord {
  id: string;
  created_date?: string;
  updated_date?: string;
  created_by?: string;
  school_id?: string | null;
  branch_id?: string | null;
  [key: string]: any;
}

export type EntityFilter = Record<string, any>;

export interface PaginatedResult<T extends EntityRecord = EntityRecord> {
  records: T[];
  total: number;
  page?: number;
  perPage?: number;
  totalPages?: number;
}

export interface PaginatedQueryOptions {
  filter?: EntityFilter;
  orFilters?: string[];
  sort?: string;
  page?: number;
  perPage?: number;
  per_page?: number;
  search?: string;
  searchFields?: string[];
  search_fields?: string[];
  select?: string;
}

export interface EntityClient<T extends EntityRecord = EntityRecord> {
  list(sort?: string, limit?: number, skip?: number, select?: string): Promise<T[]>;
  filter(query?: EntityFilter, sort?: string, limit?: number, skip?: number, select?: string): Promise<T[]>;
  listPaginated(opts?: PaginatedQueryOptions): Promise<PaginatedResult<T>>;
  get(id: string): Promise<T | null>;
  create(data: Partial<T>): Promise<T>;
  bulkCreate(records: Partial<T>[]): Promise<T[]>;
  update(id: string, data: Partial<T>): Promise<T>;
  updateMany(query: EntityFilter, data: Partial<T> | { $set: Partial<T> }): Promise<{ success: boolean }>;
  bulkUpdate(records: Partial<T>[]): Promise<T[]>;
  delete(id: string): Promise<{ id: string }>;
  deleteMany(query: EntityFilter): Promise<{ success: boolean }>;
  subscribe(callback: (event: { type?: string; id?: string; data?: T }) => void): () => void;
}

export interface SuperAdminEntityClient<T extends EntityRecord = EntityRecord> {
  list(sort?: string, limit?: number, select?: string): Promise<T[]>;
  filter(query?: EntityFilter, sort?: string, limit?: number, skip?: number, select?: string): Promise<T[]>;
  listPaginated(opts?: PaginatedQueryOptions): Promise<PaginatedResult<T>>;
  get(id: string): Promise<T | null>;
  create(data: Partial<T>): Promise<T>;
  update(id: string, data: Partial<T>): Promise<T>;
  delete(id: string): Promise<{ id: string }>;
  deleteMany(query: EntityFilter): Promise<{ success: boolean }>;
  bulkCreate(records: Partial<T>[]): Promise<T[]>;
}

export interface Base44EntitiesMap<C> {
  School: C;
  PlatformAdmin: C;
  PlatformSettings: C;
  PlatformActivityLog: C;
  SchoolSettings: C;
  SchoolUser: C;
  SchoolAIConfig: C;
  SchoolAIStatus: C;
  Branch: C;
  Department: C;
  Class: C;
  Subject: C;
  Session: C;
  Student: C;
  StaffMember: C;
  Parent: C;
  Attendance: C;
  Score: C;
  Payment: C;
  CbtExam: C;
  CbtSubmission: C;
  LibraryBook: C;
  IssuedBook: C;
  Inventory: C;
  CoachChat: C;
  ZoomLink: C;
  DutyRoster: C;
  Message: C;
  StaffNotification: C;
  ParentNotification: C;
  BonusRequest: C;
  TeacherBankDetail: C;
  PaymentHistory: C;
  RewardConfig: C;
  PerformanceActivity: C;
  PointLog: C;
  AdminActionLog: C;
  SystemAuditLog: C;
  SystemLog: C;
  ImportExportLog: C;
  SubscriptionAuditLog: C;
  LoginLog: C;
  QBox: C;
  ENote: C;
  EScheme: C;
  CardTemplate: C;
  AILog: C;
  AIJob: C;
  NotificationJob: C;
  LoginCredential: C;
  LoginIndex: C;
  SmsCredit: C;
  SmsTransaction: C;
}

export interface CoreIntegrations {
  SendEmail(params: Record<string, unknown>): Promise<any>;
  UploadFile(params: { file: File }): Promise<{ file_url?: string }>;
  UploadPublicFile(params: { file: File }): Promise<{ file_url?: string }>;
  InvokeLLM(params: Record<string, unknown>): Promise<any>;
}

export interface Base44Client {
  entities: Base44EntitiesMap<EntityClient>;
  auth: {
    me(): Promise<EntityRecord | null>;
    isAuthenticated(): Promise<boolean>;
    updateMe(data: Record<string, unknown>): Promise<EntityRecord | null>;
    logout(redirectUrl?: string): void;
    redirectToLogin(fromUrl?: string): void;
  };
  functions: {
    invoke(name: string, payload?: Record<string, unknown>): Promise<{ data?: any; [key: string]: any }>;
  };
  integrations: {
    Core: CoreIntegrations;
  };
  connectors: {
    connectAppUser(app: string): Promise<unknown>;
    disconnectAppUser(app: string): Promise<unknown>;
  };
  analytics: {
    track(event: unknown): void;
    cleanup(): void;
  };
}

export interface SuperAdminClient {
  entities: Base44EntitiesMap<SuperAdminEntityClient>;
  integrations: {
    Core: CoreIntegrations;
  };
}
