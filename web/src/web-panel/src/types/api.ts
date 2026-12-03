export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  role: "SuperAdmin" | "CompanyAdmin";
  orgId?: string | null;
  orgName?: string | null;
  customerToken?: string | null;
  twoFactorEnabled?: boolean;
}

export interface DiskInfo {
  name: string;
  fileSystem: string;
  totalGb: number;
  freeGb: number;
  usedPercent: number;
}

export interface NetworkInterfaceInfo {
  name: string;
  ipAddress: string;
  macAddress: string;
  status: string;
  gatewayIp?: string;
  dnsServers?: string;
  linkSpeedMbps?: number;
  bytesSentMb?: number;
  bytesReceivedMb?: number;
}

export interface InstalledSoftware {
  name: string;
  version: string;
  publisher: string;
  licenseInfo?: string;
}

export interface HardwareInventory {
  deviceId: string;
  remoteId: string;
  hostname: string;
  customerToken?: string;
  companyName?: string;
  osName: string;
  osVersion: string;
  osProductKey?: string;
  osLicenseStatus?: string;
  officeLicenseInfo?: string;
  architecture: string;
  cpuModel: string;
  cpuCores: number;
  totalRamMb: number;
  ramType?: string;
  manufacturer?: string;
  model?: string;
  serialNumber?: string;
  biosVersion?: string;
  gpuModel?: string;
  chassisType?: string;
  virtualizationType?: string;
  domainName?: string;
  activeUser: string;
  agentVersion: string;
  disks: DiskInfo[];
  networkInterfaces: NetworkInterfaceInfo[];
  installedSoftware: InstalledSoftware[];
  collectedAtUtc: string;
}

export interface DeviceSummary {
  deviceId: string;
  remoteId: string;
  hostname: string;
  customerToken?: string;
  companyName?: string;
  osName: string;
  activeUser: string;
  agentVersion: string;
  isOnline: boolean;
  cpuUsagePercent: number;
  ramUsagePercent: number;
  diskUsagePercent: number;
  uptimeSeconds: number;
  antivirusStatus: string;
  firewallStatus?: string;
  tag?: string;
  department?: string;
  notes?: string;
  assignedUser?: string;
  previousUser?: string;
  userEmail?: string;
  accountType?: string;
  physicalLocation?: string;
  microsoftAccount?: string;
  microsoftPassword?: string;
  rustDeskInstalled?: boolean;
  rustDeskPassword?: string | null;
  rustDeskStatusMessage?: string | null;
  openPorts?: number[];
  lastSeenUtc: string;
  location?: DeviceLocation | null;
  latestInventory?: HardwareInventory;
}

export interface DeviceLocation {
  publicIp: string;
  city: string;
  region: string;
  country: string;
  isp: string;
  latitude: number;
  longitude: number;
  resolvedAtUtc: string;
}

export interface DeviceTelemetryPoint {
  timestampUtc: string;
  cpuUsagePercent: number;
  ramUsagePercent: number;
  diskUsagePercent: number;
}

export interface AdvancedMonitoringSnapshot {
  deviceId: string;
  hostname: string;
  thermal: {
    cpuTempCelsius?: number | null;
    gpuTempCelsius?: number | null;
  };
  smartDisks: {
    driveName: string;
    model: string;
    status: string;
    powerOnDays: number;
    healthPercent: number;
    badSectors: number;
  }[];
  topProcesses: {
    pid: number;
    name: string;
    memoryMb: number;
    status: string;
  }[];
  updateStatus: {
    lastUpdateDate: string;
    installedCount: number;
    pendingCount: number;
    rebootRequired: boolean;
    autoUpdateEnabled: boolean;
    serviceStatus: string;
    recentUpdates: string[];
  };
  securityEvents: SecurityEvent[];
  collectedAtUtc: string;
}

export interface AlertEvent {
  id: string;
  deviceId: string;
  hostname: string;
  severity: string;
  ruleName: string;
  message: string;
  createdAtUtc: string;
}

export interface AlertRule {
  id: string;
  name: string;
  ruleType: string;
  threshold: number;
  severity: string;
  enabled: boolean;
  webhookUrl?: string;
}

export interface Ticket {
  id: string;
  deviceId: string;
  hostname: string;
  title: string;
  description: string;
  category: string;
  priority: string;
  status: string;
  createdAtUtc: string;
}

export interface RemoteSession {
  sessionId: string;
  hostRemoteId: string;
  requesterName: string;
  mode: string;
  status: string;
  startedAtUtc: string;
}

export interface SecurityEvent {
  id: string;
  deviceId: string;
  hostname: string;
  ruleCode: string;
  ruleName: string;
  severity: string;
  details: string;
  detectedAtUtc: string;
}

export interface ComplianceReport {
  deviceId: string;
  hostname: string;
  complianceScore: number;
  antivirusCompliant: boolean;
  firewallCompliant: boolean;
  cveFindings: {
    cveId: string;
    softwareName: string;
    installedVersion: string;
    severity: string;
    summary: string;
    remediation: string;
  }[];
  evaluatedAtUtc: string;
}

export interface ManualAsset {
  id: string;
  assetTag: string;
  deviceType: string;
  name: string;
  serialNumber: string;
  manufacturer: string;
  model: string;
  department: string;
  isDeleted: boolean;
}

export interface WarrantyRecord {
  id: string;
  assetName: string;
  serialNumber: string;
  vendor: string;
  coverageLevel: string;
  expiryDate: string;
  daysRemaining: number;
  status: string;
}

export interface SoftwareLicense {
  id: string;
  softwareName: string;
  licenseKey: string;
  tier: string;
  billingCycle: string;
  totalSeats: number;
  assignedDeviceIds?: string[];
  purchaseDate?: string;
  companyName?: string;
  location?: string;
  storageLocation?: string;
  assignedPerson?: string;
  microsoftAccount?: string;
  accountPassword?: string;
  notes?: string;
  birthDate?: string;
  expiryDate: string;
  daysRemaining: number;
}

export interface CredentialSummary {
  id: string;
  title: string;
  targetHost: string;
  protocol: string;
  username: string;
  notes: string;
  accessCount: number;
}

export interface SoftwarePackage {
  id: string;
  name: string;
  version: string;
  targetOs: string;
  bundleName: string;
  installCommand: string;
}

export interface Organization {
  id: string;
  name: string;
  roleType: string;
  planTier: string;
  maxDevices: number;
  customerToken: string;
}
