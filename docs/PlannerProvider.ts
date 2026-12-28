// 旅行手记 · v1 数据类型与可扩展的接口参考。V2 实际运行协议见 src/ai-engine.js。
// 运行时以 trip-v1.schema.json 和应用的跨字段校验为准。
export type DateYMD = string;   // YYYY-MM-DD
export type TimeHM = string;    // HH:mm
export type Id = string;        // [A-Za-z0-9_-]{1,64}
export type Yuan = number;      // 人民币元，所有旅客合计，至多两位小数
export type Minutes = number;
export type Photo = string;     // 空字符串、内嵌图片或 ZIP 内 photos/ 下的文件
export type Category = "rail" | "room" | "food" | "bus" | "spot" | "other";

export interface TravelOption {
  readonly mode: string;
  readonly duration: Minutes;
  readonly cost: Yuan;
}

export interface ItemV1 {
  readonly id?: Id;
  readonly title: string;
  readonly category?: Category;
  readonly duration: Minutes;
  readonly lock?: TimeHM;
  readonly note?: string;
  readonly place?: string;
  readonly estimate?: Yuan;
  readonly photo?: Photo;
  readonly done?: boolean;
  readonly closed?: boolean;
  readonly options?: readonly TravelOption[];
  readonly selected?: number;
}

export interface EntryV1 {
  readonly id?: Id;
  readonly title: string;
  readonly item?: Id;
  readonly category?: Category;
  readonly amount: Yuan;
  readonly day?: number;        // 首日为 0
  readonly payer?: number;      // -1 共同支付，其他为人员下标
  readonly memo?: string;
}

export interface CheckV1 {
  readonly title: string;
  readonly done?: boolean;
}

export interface DayV1 {
  readonly start?: TimeHM;
  readonly items: readonly ItemV1[];
}

export interface PlanV1 {
  readonly title: string;
  readonly days: readonly DayV1[];
  readonly entries?: readonly EntryV1[];
  readonly checks?: readonly CheckV1[];
  readonly departure?: TimeHM; // 空字符串关闭返程倒推
  readonly buffer?: Minutes;
  readonly station?: string;
}

export interface TripV1 {
  readonly kind?: "custom";
  readonly id?: Id;           // 由应用生成
  readonly archived?: boolean;
  readonly modified?: number; // 修改时间，毫秒
  readonly title: string;
  readonly destination?: string;
  readonly origin?: string;
  readonly start: DateYMD;
  readonly people?: number;
  readonly budget?: Yuan;
  readonly currency?: "CNY";
  readonly cover?: Photo;
  readonly names?: readonly string[];
  readonly active?: number;
  readonly plans: readonly PlanV1[];
}

export interface TripDocument {
  readonly format: "tripbook-trip";
  readonly version: 1;
  readonly trip: TripV1;
}

// 预留的生成接口。新攻略只包含计划和费用估计，不允许构造实付、姓名或照片。
export type DraftItem = Omit<ItemV1, "id" | "done" | "closed" | "photo"> & {
  readonly id: Id;
  readonly done?: false;
  readonly photo?: "";
};
export type DraftDay = Omit<DayV1, "items"> & {
  readonly items: readonly DraftItem[];
};
export type DraftPlan = Omit<PlanV1, "days" | "entries" | "checks"> & {
  readonly days: readonly DraftDay[];
  readonly entries?: readonly [];
  readonly checks?: readonly { readonly title: string; readonly done?: false }[];
};
export type DraftDocument = Omit<TripDocument, "trip"> & {
  readonly trip: Omit<TripV1, "plans" | "names" | "cover" | "id" | "archived" | "modified"> & {
    readonly plans: readonly DraftPlan[];
    readonly names?: never;
    readonly cover?: "";
  };
};

export interface FixedTime {
  readonly day: number;
  readonly time: TimeHM;
  readonly title: string;
  readonly duration: Minutes;
  readonly category?: Category;
  readonly estimate?: Yuan;
}

export interface TravelRequest {
  readonly version: 1;
  readonly origin: string;
  readonly destination: string;
  readonly start: DateYMD;
  readonly dayCount: number;
  readonly people: number;
  readonly budget?: Yuan;
  readonly currency: "CNY";
  readonly planCount: number;
  readonly preferences: readonly string[];
  readonly fixed: readonly FixedTime[];
  readonly departure?: TimeHM;
  readonly station?: string;
  readonly buffer?: Minutes;
}

// 只发送获准参与本次调整的片段。已完成、有实付、已锁时的项目只作为约束。
export interface RevisionRequest {
  readonly version: 1;
  readonly instruction: string;
  readonly baseRevision: string;
  readonly planIndex: number;
  readonly dayIndex: number;
  readonly start: TimeHM;
  readonly people: number;
  readonly remainingBudget?: Yuan;
  readonly editableItems: readonly DraftItem[];
  readonly fixed: readonly FixedTime[];
  readonly departure?: TimeHM;
  readonly buffer?: Minutes;
  readonly station?: string;
}

// 本地按 ID 匹配，仅接受这四种操作。afterId 为 null 代表插入该日首位。
export type ProposedChange =
  | { readonly op: "add"; readonly afterId: Id | null; readonly item: Omit<DraftItem, "lock"> }
  | { readonly op: "update"; readonly itemId: Id;
      readonly fields: Partial<Omit<DraftItem, "id" | "lock" | "done" | "photo">> }
  | { readonly op: "remove"; readonly itemId: Id }
  | { readonly op: "move"; readonly itemId: Id; readonly afterId: Id | null };

export interface Proposal {
  readonly baseRevision: string;
  readonly planIndex: number;
  readonly dayIndex: number;
  readonly changes: readonly ProposedChange[];
  readonly reason: string;
}

// 待核实内容随预览展示，不作为额外字段写入 v1 攻略。
export type Result<T> =
  | { readonly ok: true; readonly value: T; readonly verify: readonly string[] }
  | { readonly ok: false; readonly code: "unavailable" | "cancelled" | "invalid" | "incomplete";
      readonly message: string };

export interface PlannerProvider {
  generate(request: TravelRequest): Promise<Result<DraftDocument>>;
  revise(request: RevisionRequest): Promise<Result<Proposal>>;
}
