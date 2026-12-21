import { useEffect, useState } from "react";
import { EnvelopeSimple, Key, Plus, Trash } from "@phosphor-icons/react";
import { Badge } from "../../components/ui/Badge";
import { Modal } from "../../components/ui/Modal";
import { Select } from "../../components/ui/Select";
import { Pagination, DEFAULT_PAGE_SIZE_OPTIONS } from "../../components/ui/Pagination";
import { roleLabels, useSession } from "../../lib/session";
import { useUsers } from "../../lib/hooks";
import { usageApi, usersApi, ApiError, type UsageSummaryRow, type UserOwnedDataCounts } from "../../lib/api";
import type { AppUser, Role } from "../../lib/types";

const roleTone: Record<Role, "ink" | "blue" | "green" | "yellow"> = {
  admin: "ink",
  manager: "blue",
  sales: "green",
  seo: "yellow",
};

const statusLabel: Record<AppUser["status"], string> = {
  active: "Đang hoạt động",
  invited: "Đã mời",
  disabled: "Đã khoá",
};

const OWNED_DATA_LABELS: [keyof UserOwnedDataCounts, string][] = [
  ["leads", "lead"],
  ["orders", "đơn hàng"],
  ["tickets", "ticket"],
  ["ticketComments", "bình luận ticket"],
  ["ticketImages", "ảnh ticket"],
  ["leadActivities", "lần chăm sóc khách"],
  ["reminders", "lịch nhắc"],
  ["auditLogs", "dòng lịch sử sửa"],
];

export function AdminUsers() {
  const { users, loading, reload } = useUsers();
  const { currentUser } = useSession();
  const canDelete = !!currentUser?.isSuperAdmin;

  // null = chưa tải được: không hiện "Chưa mở app" khi thật ra là lỗi mạng.
  const [usage, setUsage] = useState<Record<string, UsageSummaryRow> | null>(null);
  useEffect(() => {
    usageApi
      .summary()
      .then((rows) => setUsage(Object.fromEntries(rows.map((r) => [r.userId, r]))))
      .catch(() => undefined);
  }, []);

  const [deleteFor, setDeleteFor] = useState<AppUser | null>(null);
  const [ownedData, setOwnedData] = useState<UserOwnedDataCounts | null>(null);
  const [transferToId, setTransferToId] = useState("");
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const hasOwnedData = !!ownedData && Object.values(ownedData).some((n) => n > 0);
  // Ưu tiên người cùng vai trò lên đầu (VD xoá sales thì chuyển lead cho sales khác).
  const transferCandidates = deleteFor
    ? users
        .filter((u) => u.id !== deleteFor.id && u.status !== "disabled")
        .sort((a, b) => Number(b.role === deleteFor.role) - Number(a.role === deleteFor.role))
    : [];

  async function openDelete(u: AppUser) {
    setDeleteFor(u);
    setOwnedData(null);
    setTransferToId("");
    setDeleteError(null);
    try {
      setOwnedData(await usersApi.deletePreview(u.id));
    } catch (err) {
      setDeleteError(err instanceof ApiError ? err.message : "Không tải được dữ liệu của tài khoản này.");
    }
  }

  async function confirmDelete() {
    if (!deleteFor || !ownedData) return;
    if (hasOwnedData && !transferToId) return setDeleteError("Hãy chọn người nhận lại dữ liệu.");
    setDeleting(true);
    setDeleteError(null);
    try {
      await usersApi.remove(deleteFor.id, hasOwnedData ? transferToId : undefined);
      setDeleteFor(null);
      reload();
    } catch (err) {
      setDeleteError(err instanceof ApiError ? err.message : "Không xoá được tài khoản.");
    } finally {
      setDeleting(false);
    }
  }
  const [showInvite, setShowInvite] = useState(false);
  const [form, setForm] = useState({
    name: "",
    email: "",
    role: "sales" as Role,
    team: "",
    password: "",
  });
  const [inviteError, setInviteError] = useState<string | null>(null);

  const [resetFor, setResetFor] = useState<AppUser | null>(null);
  const [newPassword, setNewPassword] = useState("");
  const [resetError, setResetError] = useState<string | null>(null);
  const [resetDone, setResetDone] = useState(false);

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE_OPTIONS[0]);
  const totalPages = Math.max(1, Math.ceil(users.length / pageSize));
  const pagedUsers = users.slice((page - 1) * pageSize, page * pageSize);

  useEffect(() => {
    setPage(1);
  }, [pageSize]);

  async function updateRole(id: string, role: Role) {
    await usersApi.updateRole(id, role);
    reload();
  }

  const [verifySentFor, setVerifySentFor] = useState<string | null>(null);
  const [verifyError, setVerifyError] = useState<{ id: string; message: string } | null>(null);
  async function resendVerification(u: AppUser) {
    setVerifyError(null);
    try {
      await usersApi.sendVerification(u.id);
      setVerifySentFor(u.id);
    } catch (err) {
      setVerifyError({ id: u.id, message: err instanceof ApiError ? err.message : "Không gửi được email" });
    }
  }

  async function updateStatus(id: string, status: AppUser["status"]) {
    await usersApi.updateStatus(id, status);
    reload();
  }

  async function invite() {
    if (!form.name.trim() || !form.email.trim() || form.password.length < 8) return;
    setInviteError(null);
    try {
      await usersApi.invite(form);
      setForm({ name: "", email: "", role: "sales", team: "", password: "" });
      setShowInvite(false);
      reload();
    } catch (err) {
      setInviteError(err instanceof ApiError ? err.message : "Không tạo được tài khoản.");
    }
  }

  async function submitReset() {
    if (!resetFor || newPassword.length < 8) return;
    setResetError(null);
    try {
      await usersApi.resetPassword(resetFor.id, newPassword);
      setResetDone(true);
      reload();
    } catch (err) {
      setResetError(err instanceof ApiError ? err.message : "Không đặt lại được mật khẩu.");
    }
  }

  function closeReset() {
    setResetFor(null);
    setNewPassword("");
    setResetError(null);
    setResetDone(false);
  }

  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-6">
      <div className="flex items-center justify-between">
        <p className="text-sm text-muted">
          Quản lý tài khoản và phân quyền theo vai trò trong hệ thống.
        </p>
        <button
          onClick={() => {
            setInviteError(null);
            setShowInvite(true);
          }}
          className="flex items-center gap-2 rounded-lg bg-ink px-4 py-2 text-sm font-medium text-white active:scale-[0.98]"
        >
          <Plus size={16} />
          Thêm người dùng
        </button>
      </div>

      <div className="fade-up overflow-hidden rounded-xl border border-border bg-surface">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-sm">
            <thead>
              <tr className="border-b border-border text-left text-xs uppercase tracking-wider text-muted">
                <th className="px-6 py-3 font-medium">Họ tên</th>
                <th className="px-6 py-3 font-medium">Email</th>
                <th className="px-6 py-3 font-medium">Xác minh</th>
                <th className="px-6 py-3 font-medium">Team</th>
                <th className="px-6 py-3 font-medium">Vai trò</th>
                <th className="px-6 py-3 font-medium">Trạng thái</th>
                <th className="px-6 py-3 font-medium" />
              </tr>
            </thead>
            <tbody>
              {!loading &&
                pagedUsers.map((u) => (
                  <tr key={u.id} className="border-b border-border last:border-0">
                    <td className="px-6 py-3 font-medium text-ink-soft">
                      {u.name}
                      {u.mustChangePassword && u.status !== "disabled" && (
                        <p
                          className="mt-0.5 text-[11px] font-normal text-pale-yellow-ink"
                          title="Người này vẫn dùng mật khẩu admin cấp - sẽ bị yêu cầu tự đổi khi đăng nhập"
                        >
                          Chưa đổi mật khẩu
                        </p>
                      )}
                      {usage && (
                        <p
                          className="mt-0.5 text-[11px] font-normal text-muted"
                          title={
                            usage[u.id] &&
                            `Mở Tổng quan ${usage[u.id].dashboardViews} lần · Gần nhất: ${new Date(
                              usage[u.id].lastAt,
                            ).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}`
                          }
                        >
                          {usage[u.id]
                            ? `Dùng ${usage[u.id].activeDays}/30 ngày`
                            : "Chưa mở app"}
                        </p>
                      )}
                    </td>
                    <td className="px-6 py-3 text-muted">{u.email}</td>
                    <td className="px-6 py-3">
                      {u.emailVerifiedAt ? (
                        <Badge tone="green">Đã xác minh</Badge>
                      ) : (
                        <button
                          onClick={() => resendVerification(u)}
                          disabled={verifySentFor === u.id}
                          title="Gửi lại email xác minh tới người này"
                          className="inline-flex items-center gap-1.5 text-xs font-medium text-pale-yellow-ink hover:text-ink disabled:opacity-60"
                        >
                          <EnvelopeSimple size={14} />
                          {verifySentFor === u.id ? "Đã gửi" : "Chưa · gửi lại"}
                        </button>
                      )}
                      {verifyError?.id === u.id && (
                        <p className="mt-1 max-w-48 text-[11px] text-pale-red-ink">{verifyError.message}</p>
                      )}
                    </td>
                    <td className="px-6 py-3 text-muted">{u.team ?? "—"}</td>
                    <td className="px-6 py-3">
                      <select
                        value={u.role}
                        onChange={(e) => updateRole(u.id, e.target.value as Role)}
                        className={`rounded-full border-0 px-2.5 py-1 text-[11px] font-medium uppercase tracking-wide outline-none ${
                          {
                            ink: "bg-ink text-white",
                            blue: "bg-pale-blue text-pale-blue-ink",
                            green: "bg-pale-green text-pale-green-ink",
                            yellow: "bg-pale-yellow text-pale-yellow-ink",
                          }[roleTone[u.role]]
                        }`}
                      >
                        {(Object.keys(roleLabels) as Role[]).map((r) => (
                          <option key={r} value={r}>
                            {roleLabels[r]}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="px-6 py-3">
                      <select
                        value={u.status}
                        onChange={(e) =>
                          updateStatus(u.id, e.target.value as AppUser["status"])
                        }
                        className="rounded-lg border border-border bg-surface px-2 py-1 text-xs outline-none focus:border-ink"
                      >
                        {(Object.keys(statusLabel) as AppUser["status"][]).map((s) => (
                          <option key={s} value={s}>
                            {statusLabel[s]}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="px-6 py-3 text-right">
                      <button
                        onClick={() => setResetFor(u)}
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-soft hover:text-ink"
                      >
                        <Key size={14} />
                        Đặt lại MK
                      </button>
                      {canDelete && u.id !== currentUser?.id && (
                        <button
                          onClick={() => openDelete(u)}
                          className="ml-4 inline-flex items-center gap-1.5 text-xs font-medium text-pale-red-ink hover:text-ink"
                        >
                          <Trash size={14} />
                          Xoá
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              {loading && (
                <tr>
                  <td colSpan={7} className="px-6 py-10 text-center text-muted">
                    Đang tải...
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {!loading && (
          <Pagination
            page={page}
            pageSize={pageSize}
            total={users.length}
            totalPages={totalPages}
            onPageChange={setPage}
            onPageSizeChange={setPageSize}
            itemLabel="người dùng"
          />
        )}
      </div>

      {showInvite && (
        <Modal title="Thêm người dùng" onClose={() => setShowInvite(false)}>
          <div className="flex flex-col gap-3">
            <label className="flex flex-col gap-1">
              <span className="text-xs font-medium uppercase tracking-wider text-muted">
                Họ tên
              </span>
              <input
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                className="rounded-lg border border-border bg-surface px-3 py-2 text-sm outline-none focus:border-ink"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-xs font-medium uppercase tracking-wider text-muted">
                Email công ty
              </span>
              <input
                type="email"
                value={form.email}
                onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
                placeholder="ten@congty.vn"
                className="rounded-lg border border-border bg-surface px-3 py-2 text-sm outline-none focus:border-ink"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-xs font-medium uppercase tracking-wider text-muted">
                Team
              </span>
              <input
                value={form.team}
                onChange={(e) => setForm((f) => ({ ...f, team: e.target.value }))}
                placeholder="VD: Kinh doanh Miền Nam"
                className="rounded-lg border border-border bg-surface px-3 py-2 text-sm outline-none focus:border-ink"
              />
            </label>
            <Select
              label="Vai trò"
              value={form.role}
              onChange={(e) => setForm((f) => ({ ...f, role: e.target.value as Role }))}
            >
              {(Object.keys(roleLabels) as Role[]).map((r) => (
                <option key={r} value={r}>
                  {roleLabels[r]}
                </option>
              ))}
            </Select>
            <label className="flex flex-col gap-1">
              <span className="text-xs font-medium uppercase tracking-wider text-muted">
                Mật khẩu ban đầu (≥ 8 ký tự)
              </span>
              <input
                type="text"
                value={form.password}
                onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))}
                placeholder="Báo mật khẩu này cho nhân viên qua Zalo/gặp trực tiếp"
                className="rounded-lg border border-border bg-surface px-3 py-2 text-sm outline-none focus:border-ink"
              />
            </label>
            {inviteError && <p className="text-xs text-pale-red-ink">{inviteError}</p>}
            <button
              onClick={invite}
              className="mt-2 rounded-lg bg-ink px-4 py-2.5 text-sm font-medium text-white active:scale-[0.98]"
            >
              Tạo tài khoản
            </button>
          </div>
        </Modal>
      )}

      {resetFor && (
        <Modal title={`Đặt lại mật khẩu — ${resetFor.name}`} onClose={closeReset}>
          {resetDone ? (
            <p className="text-sm text-pale-green-ink">
              Đã đặt lại mật khẩu. Báo mật khẩu mới cho nhân viên qua Zalo/gặp trực tiếp — họ sẽ được yêu cầu
              tự đổi sang mật khẩu riêng ở lần đăng nhập tới.
            </p>
          ) : (
            <div className="flex flex-col gap-3">
              <label className="flex flex-col gap-1">
                <span className="text-xs font-medium uppercase tracking-wider text-muted">
                  Mật khẩu mới (≥ 8 ký tự)
                </span>
                <input
                  type="text"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="rounded-lg border border-border bg-surface px-3 py-2 text-sm outline-none focus:border-ink"
                />
              </label>
              {resetError && <p className="text-xs text-pale-red-ink">{resetError}</p>}
              <button
                onClick={submitReset}
                className="mt-2 rounded-lg bg-ink px-4 py-2.5 text-sm font-medium text-white active:scale-[0.98]"
              >
                Đặt lại mật khẩu
              </button>
            </div>
          )}
        </Modal>
      )}

      {deleteFor && (
        <Modal title={`Xoá tài khoản — ${deleteFor.name}`} onClose={() => !deleting && setDeleteFor(null)}>
          <div className="flex flex-col gap-3 text-sm">
            <p className="text-ink-soft">
              Tài khoản <span className="font-medium">{deleteFor.email}</span> sẽ bị xoá vĩnh viễn và không đăng nhập
              được nữa. Nếu chỉ muốn tạm chặn, hãy đổi trạng thái sang <span className="font-medium">Đã khoá</span>.
            </p>

            {!ownedData && !deleteError && <p className="text-muted">Đang kiểm tra dữ liệu của tài khoản...</p>}

            {ownedData && hasOwnedData && (
              <>
                <div className="rounded-lg bg-pale-yellow p-3 text-pale-yellow-ink">
                  <p>Dữ liệu sẽ được chuyển cho người nhận:</p>
                  <ul className="mt-1 list-inside list-disc">
                    {OWNED_DATA_LABELS.filter(([k]) => ownedData[k] > 0).map(([k, label]) => (
                      <li key={k}>
                        {ownedData[k]} {label}
                      </li>
                    ))}
                  </ul>
                </div>
                <label className="flex flex-col gap-1">
                  <span className="text-xs font-medium uppercase tracking-wider text-muted">Chuyển dữ liệu cho</span>
                  <select
                    value={transferToId}
                    onChange={(e) => setTransferToId(e.target.value)}
                    className="rounded-lg border border-border bg-surface px-3 py-2 text-sm outline-none focus:border-ink"
                  >
                    <option value="">— Chọn người nhận —</option>
                    {transferCandidates.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.name} · {roleLabels[u.role]}
                      </option>
                    ))}
                  </select>
                </label>
              </>
            )}

            {ownedData && !hasOwnedData && (
              <p className="text-muted">Tài khoản này chưa có lead, đơn hàng hay ticket nào.</p>
            )}

            <p className="text-xs text-muted">Lịch sử chat Trợ lý AI của người này cũng bị xoá. Không thể hoàn tác.</p>
            {deleteError && <p className="text-xs text-pale-red-ink">{deleteError}</p>}
            <button
              onClick={confirmDelete}
              disabled={!ownedData || deleting || (hasOwnedData && !transferToId)}
              className="mt-2 rounded-lg bg-pale-red-ink px-4 py-2.5 text-sm font-medium text-white active:scale-[0.98] disabled:opacity-50"
            >
              {deleting ? "Đang xoá..." : "Xoá vĩnh viễn"}
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
