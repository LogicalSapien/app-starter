import React, { useState, useEffect, useCallback } from "react";
import { useAlert } from "@/contexts/AlertContext";
import { promptTemplatesApi } from "@/lib/api";
import {
  PlusIcon,
  PencilIcon,
  EyeIcon,
  XMarkIcon,
  DocumentDuplicateIcon,
  ArrowUpCircleIcon,
  ChartBarIcon,
  TrashIcon,
  ArrowPathIcon,
  CheckCircleIcon,
  XCircleIcon,
  ClipboardDocumentCheckIcon,
  ArrowsRightLeftIcon,
} from "@heroicons/react/24/outline";

interface PromptTemplate {
  id: string;
  name: string;
  version: number;
  content: string;
  description?: string;
  label: string;
  isActive: boolean;
  abWeight: number;
  usageCount: number;
  miscInfo?: unknown;
  reviewStatus?: string;
  approvedBy?: string;
  approvedAt?: string;
  reviewNotes?: string;
  createdBy?: string;
  updatedBy?: string;
  createdAt: string;
  updatedAt: string;
}

interface PromptNameSummary {
  name: string;
  latestVersion: number;
  productionVersion: number | null;
  totalVersions: number;
  totalUsage: number;
}

type ViewMode = "names" | "all" | "analytics";

const LABEL_COLORS: Record<string, string> = {
  production: "bg-green-100 text-green-800",
  staging: "bg-yellow-100 text-yellow-800",
  draft: "bg-blue-100 text-blue-800",
  archived: "bg-gray-100 text-gray-500",
};

const REVIEW_STATUS_COLORS: Record<string, string> = {
  none: "",
  pending: "bg-amber-100 text-amber-800",
  approved: "bg-emerald-100 text-emerald-800",
  rejected: "bg-red-100 text-red-800",
};

export default function PromptTemplatesPage() {
  const { showAlert } = useAlert();

  const [viewMode, setViewMode] = useState<ViewMode>("names");
  const [names, setNames] = useState<PromptNameSummary[]>([]);
  const [templates, setTemplates] = useState<PromptTemplate[]>([]);
  const [analytics, setAnalytics] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  // Version detail view
  const [selectedName, setSelectedName] = useState<string | null>(null);
  const [versions, setVersions] = useState<PromptTemplate[]>([]);
  const [versionsLoading, setVersionsLoading] = useState(false);

  // Modals
  const [viewingTemplate, setViewingTemplate] =
    useState<PromptTemplate | null>(null);
  const [editingTemplate, setEditingTemplate] =
    useState<PromptTemplate | null>(null);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Diff modal
  const [diffData, setDiffData] = useState<any>(null);
  const [diffSelectMode, setDiffSelectMode] = useState(false);
  const [diffFromTemplate, setDiffFromTemplate] =
    useState<PromptTemplate | null>(null);

  // Create/Edit form
  const [formData, setFormData] = useState({
    name: "",
    content: "",
    description: "",
    label: "draft",
    isActive: true,
    abWeight: "100",
  });

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      if (viewMode === "names") {
        const res = await promptTemplatesApi.names();
        setNames((res as any).data || []);
      } else if (viewMode === "all") {
        const res = await promptTemplatesApi.list();
        setTemplates((res as any).data || []);
      } else if (viewMode === "analytics") {
        const res = await promptTemplatesApi.analytics();
        setAnalytics((res as any).data || []);
      }
    } catch (err) {
      console.error("Error fetching prompt templates:", err);
      showAlert("Failed to fetch prompt templates", "error");
    } finally {
      setLoading(false);
    }
  }, [viewMode]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const fetchVersions = async (name: string) => {
    setSelectedName(name);
    setVersionsLoading(true);
    try {
      const res = await promptTemplatesApi.versions(name);
      setVersions((res as any).data || []);
    } catch {
      showAlert("Failed to fetch versions", "error");
    } finally {
      setVersionsLoading(false);
    }
  };

  const resetForm = () => {
    setFormData({
      name: "",
      content: "",
      description: "",
      label: "draft",
      isActive: true,
      abWeight: "100",
    });
  };

  const openCreate = () => {
    resetForm();
    setEditingTemplate(null);
    setShowCreateModal(true);
  };

  const openEdit = (t: PromptTemplate) => {
    setEditingTemplate(t);
    setFormData({
      name: t.name,
      content: t.content,
      description: t.description || "",
      label: t.label,
      isActive: t.isActive,
      abWeight: String(t.abWeight),
    });
    setShowCreateModal(true);
  };

  const handleSave = async () => {
    if (isSubmitting) return;
    setIsSubmitting(true);
    try {
      if (!formData.name.trim() || !formData.content.trim()) {
        showAlert("Name and content are required", "error");
        return;
      }
      if (editingTemplate) {
        await promptTemplatesApi.update(editingTemplate.id, {
          content: formData.content,
          description: formData.description,
          label: formData.label,
          isActive: formData.isActive,
          abWeight: formData.abWeight,
        });
        showAlert("Prompt template updated", "success");
      } else {
        await promptTemplatesApi.create({
          name: formData.name.trim(),
          content: formData.content,
          description: formData.description,
          label: formData.label,
          isActive: formData.isActive,
          abWeight: formData.abWeight,
        });
        showAlert("Prompt template created", "success");
      }
      setShowCreateModal(false);
      resetForm();
      setEditingTemplate(null);
      fetchData();
      if (selectedName) fetchVersions(selectedName);
    } catch (err: any) {
      showAlert(err.message || "Failed to save prompt template", "error");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handlePromote = async (id: string) => {
    try {
      await promptTemplatesApi.promote(id);
      showAlert("Promoted to production", "success");
      fetchData();
      if (selectedName) fetchVersions(selectedName);
    } catch (err: any) {
      showAlert(err?.message || "Failed to promote", "error");
    }
  };

  const handleClone = async (id: string) => {
    try {
      await promptTemplatesApi.clone(id);
      showAlert("Cloned as new draft", "success");
      fetchData();
      if (selectedName) fetchVersions(selectedName);
    } catch {
      showAlert("Failed to clone", "error");
    }
  };

  const handleDelete = async (id: string) => {
    if (!window.confirm("Archive this prompt template?")) return;
    try {
      await promptTemplatesApi.remove(id);
      showAlert("Prompt template archived", "success");
      fetchData();
      if (selectedName) fetchVersions(selectedName);
    } catch {
      showAlert("Failed to archive", "error");
    }
  };

  const handleRollback = async (name: string) => {
    if (
      !window.confirm(
        `Rollback "${name}" to the previous production version?`,
      )
    )
      return;
    try {
      const res: any = await promptTemplatesApi.rollback(name);
      showAlert(res.message || "Rolled back successfully", "success");
      fetchData();
      if (selectedName) fetchVersions(selectedName);
    } catch (err: any) {
      showAlert(err?.message || "Failed to rollback", "error");
    }
  };

  const handleSubmitReview = async (id: string) => {
    try {
      await promptTemplatesApi.submitReview(id);
      showAlert("Submitted for review", "success");
      if (selectedName) fetchVersions(selectedName);
    } catch (err: any) {
      showAlert(err?.message || "Failed to submit for review", "error");
    }
  };

  const handleApprove = async (id: string) => {
    const notes = window.prompt("Approval notes (optional):");
    try {
      await promptTemplatesApi.approve(id, notes || undefined);
      showAlert("Template approved", "success");
      if (selectedName) fetchVersions(selectedName);
    } catch (err: any) {
      showAlert(err?.message || "Failed to approve", "error");
    }
  };

  const handleReject = async (id: string) => {
    const notes = window.prompt("Rejection reason:");
    if (!notes) return;
    try {
      await promptTemplatesApi.reject(id, notes);
      showAlert("Template rejected", "success");
      if (selectedName) fetchVersions(selectedName);
    } catch (err: any) {
      showAlert(err?.message || "Failed to reject", "error");
    }
  };

  const handleStartDiff = (template: PromptTemplate) => {
    if (!diffSelectMode) {
      setDiffFromTemplate(template);
      setDiffSelectMode(true);
      showAlert(
        `Select another version to compare with v${template.version}`,
        "info",
      );
    } else if (diffFromTemplate && diffFromTemplate.id !== template.id) {
      loadDiff(diffFromTemplate.id, template.id);
      setDiffSelectMode(false);
      setDiffFromTemplate(null);
    }
  };

  const loadDiff = async (fromId: string, toId: string) => {
    try {
      const res: any = await promptTemplatesApi.diff(fromId, toId);
      setDiffData(res.data);
    } catch {
      showAlert("Failed to load diff", "error");
    }
  };

  return (
    <div className="mx-auto max-w-7xl">
      {/* Header */}
      <div className="mb-6 flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-secondary-900">
            Prompt Templates
          </h1>
          <p className="mt-1 text-sm text-secondary-500">
            Manage versioned prompt templates for AI agents
          </p>
        </div>
        <button
          onClick={openCreate}
          className="inline-flex items-center gap-2 rounded-lg bg-primary-600 px-4 py-2 text-sm font-medium text-white hover:bg-primary-700"
        >
          <PlusIcon className="h-4 w-4" />
          New Template
        </button>
      </div>

      {/* View Mode Tabs */}
      <div className="mb-6 flex border-b border-secondary-200">
        {(
          [
            { key: "names", label: "By Name" },
            { key: "all", label: "All Versions" },
            { key: "analytics", label: "Analytics" },
          ] as const
        ).map(({ key, label }) => (
          <button
            key={key}
            onClick={() => {
              setViewMode(key);
              setSelectedName(null);
              setDiffSelectMode(false);
              setDiffFromTemplate(null);
            }}
            className={`border-b-2 px-4 py-2 text-sm font-medium transition-colors ${
              viewMode === key
                ? "border-primary-600 text-primary-600"
                : "border-transparent text-secondary-500 hover:text-secondary-700"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Diff select mode banner */}
      {diffSelectMode && (
        <div className="mb-4 flex items-center justify-between rounded-lg border border-blue-200 bg-blue-50 p-3">
          <span className="text-sm text-blue-800">
            Click another version to compare with v
            {diffFromTemplate?.version}
          </span>
          <button
            onClick={() => {
              setDiffSelectMode(false);
              setDiffFromTemplate(null);
            }}
            className="text-sm text-blue-600 hover:text-blue-800"
          >
            Cancel
          </button>
        </div>
      )}

      {loading ? (
        <div className="flex justify-center py-12">
          <div className="h-8 w-8 animate-spin rounded-full border-b-2 border-primary-600" />
        </div>
      ) : (
        <>
          {/* Names View */}
          {viewMode === "names" && !selectedName && (
            <div className="grid gap-4">
              {names.length === 0 ? (
                <p className="py-8 text-center text-secondary-500">
                  No prompt templates found. Seed the database or create one.
                </p>
              ) : (
                names.map((n) => (
                  <div
                    key={n.name}
                    className="cursor-pointer rounded-lg border border-secondary-200 bg-white p-4 transition-shadow hover:shadow-sm"
                    onClick={() => fetchVersions(n.name)}
                  >
                    <div className="flex items-center justify-between">
                      <div>
                        <h3 className="font-medium text-secondary-900">
                          {n.name}
                        </h3>
                        <div className="mt-1 flex items-center gap-4 text-sm text-secondary-500">
                          <span>{n.totalVersions} version(s)</span>
                          <span>
                            Production: v{n.productionVersion || "none"}
                          </span>
                          <span>
                            {n.totalUsage.toLocaleString()} total uses
                          </span>
                        </div>
                      </div>
                      <span className="text-sm text-secondary-400">
                        Latest: v{n.latestVersion}
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {/* Version Detail View */}
          {viewMode === "names" && selectedName && (
            <div>
              <div className="mb-4 flex items-center justify-between">
                <div>
                  <button
                    onClick={() => {
                      setSelectedName(null);
                      setDiffSelectMode(false);
                    }}
                    className="mb-2 flex items-center gap-1 text-sm text-primary-600 hover:text-primary-800"
                  >
                    &larr; Back to all prompts
                  </button>
                  <h2 className="text-lg font-semibold text-secondary-900">
                    Versions of &quot;{selectedName}&quot;
                  </h2>
                </div>
                {versions.length > 1 && (
                  <button
                    onClick={() => handleRollback(selectedName)}
                    className="inline-flex items-center gap-1 rounded-lg border border-amber-200 px-3 py-1.5 text-xs text-amber-600 hover:text-amber-800"
                    title="Rollback to previous production version"
                  >
                    <ArrowPathIcon className="h-4 w-4" /> Rollback
                  </button>
                )}
              </div>
              {versionsLoading ? (
                <div className="flex justify-center py-8">
                  <div className="h-6 w-6 animate-spin rounded-full border-b-2 border-primary-600" />
                </div>
              ) : (
                <div className="space-y-3">
                  {versions.map((v) => (
                    <VersionCard
                      key={v.id}
                      template={v}
                      diffSelectMode={diffSelectMode}
                      onView={() => setViewingTemplate(v)}
                      onEdit={() => openEdit(v)}
                      onPromote={() => handlePromote(v.id)}
                      onClone={() => handleClone(v.id)}
                      onDelete={() => handleDelete(v.id)}
                      onDiff={() => handleStartDiff(v)}
                      onSubmitReview={() => handleSubmitReview(v.id)}
                      onApprove={() => handleApprove(v.id)}
                      onReject={() => handleReject(v.id)}
                    />
                  ))}
                </div>
              )}
            </div>
          )}

          {/* All Versions View */}
          {viewMode === "all" && (
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-secondary-200">
                <thead className="bg-secondary-50">
                  <tr>
                    <th className="px-4 py-3 text-left text-xs font-medium uppercase text-secondary-500">
                      Name
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-medium uppercase text-secondary-500">
                      Version
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-medium uppercase text-secondary-500">
                      Label
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-medium uppercase text-secondary-500">
                      Review
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-medium uppercase text-secondary-500">
                      Usage
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-medium uppercase text-secondary-500">
                      A/B Weight
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-medium uppercase text-secondary-500">
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-secondary-200 bg-white">
                  {templates.map((t) => (
                    <tr key={t.id} className="hover:bg-secondary-50">
                      <td className="px-4 py-3 text-sm font-medium text-secondary-900">
                        {t.name}
                      </td>
                      <td className="px-4 py-3 text-sm text-secondary-600">
                        v{t.version}
                      </td>
                      <td className="px-4 py-3">
                        <LabelBadge label={t.label} />
                      </td>
                      <td className="px-4 py-3">
                        {t.reviewStatus && t.reviewStatus !== "none" && (
                          <ReviewStatusBadge status={t.reviewStatus} />
                        )}
                      </td>
                      <td className="px-4 py-3 text-sm text-secondary-600">
                        {t.usageCount.toLocaleString()}
                      </td>
                      <td className="px-4 py-3 text-sm text-secondary-600">
                        {t.abWeight}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-1">
                          <button
                            onClick={() => setViewingTemplate(t)}
                            className="p-1 text-secondary-400 hover:text-primary-600"
                            title="View"
                          >
                            <EyeIcon className="h-4 w-4" />
                          </button>
                          <button
                            onClick={() => openEdit(t)}
                            className="p-1 text-secondary-400 hover:text-primary-600"
                            title="Edit"
                          >
                            <PencilIcon className="h-4 w-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Analytics View */}
          {viewMode === "analytics" && (
            <div className="grid gap-6">
              {analytics.length === 0 ? (
                <p className="py-8 text-center text-secondary-500">
                  No analytics data available.
                </p>
              ) : (
                analytics.map((a: any) => (
                  <div
                    key={a.name}
                    className="rounded-lg border border-secondary-200 bg-white p-4"
                  >
                    <div className="mb-3 flex items-center justify-between">
                      <h3 className="font-medium text-secondary-900">
                        {a.name}
                      </h3>
                      <div className="flex items-center gap-2">
                        <ChartBarIcon className="h-4 w-4 text-secondary-400" />
                        <span className="text-sm font-semibold text-secondary-700">
                          {a.totalUsage.toLocaleString()} total uses
                        </span>
                      </div>
                    </div>
                    <div className="space-y-2">
                      {a.versions.map((v: any) => {
                        const pct =
                          a.totalUsage > 0
                            ? Math.round(
                                (v.usageCount / a.totalUsage) * 100,
                              )
                            : 0;
                        return (
                          <div
                            key={`${v.version}-${v.label}`}
                            className="flex items-center gap-3"
                          >
                            <span className="w-12 text-sm text-secondary-600">
                              v{v.version}
                            </span>
                            <LabelBadge label={v.label} />
                            <div className="h-2 flex-1 rounded-full bg-secondary-100">
                              <div
                                className="h-2 rounded-full bg-primary-500 transition-all"
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                            <span className="w-24 text-right text-sm text-secondary-500">
                              {v.usageCount.toLocaleString()} ({pct}%)
                            </span>
                            {v.successRate !== null &&
                              v.successRate !== undefined && (
                                <span
                                  className={`w-20 text-right text-xs ${v.successRate >= 80 ? "text-green-600" : v.successRate >= 50 ? "text-amber-600" : "text-red-600"}`}
                                >
                                  {v.successRate}% ok
                                </span>
                              )}
                            <span className="w-16 text-right text-xs text-secondary-400">
                              wt: {v.abWeight}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
        </>
      )}

      {/* View Modal */}
      {viewingTemplate && (
        <Modal onClose={() => setViewingTemplate(null)} title="View Prompt">
          <div className="space-y-4">
            <div className="flex items-center gap-3">
              <h3 className="font-semibold text-secondary-900">
                {viewingTemplate.name}
              </h3>
              <span className="text-sm text-secondary-500">
                v{viewingTemplate.version}
              </span>
              <LabelBadge label={viewingTemplate.label} />
              {viewingTemplate.reviewStatus &&
                viewingTemplate.reviewStatus !== "none" && (
                  <ReviewStatusBadge status={viewingTemplate.reviewStatus} />
                )}
            </div>
            {viewingTemplate.description && (
              <p className="text-sm text-secondary-600">
                {viewingTemplate.description}
              </p>
            )}
            <div className="grid grid-cols-3 gap-4 text-sm">
              <div>
                <span className="text-secondary-500">Usage:</span>{" "}
                {viewingTemplate.usageCount.toLocaleString()}
              </div>
              <div>
                <span className="text-secondary-500">A/B Weight:</span>{" "}
                {viewingTemplate.abWeight}
              </div>
              <div>
                <span className="text-secondary-500">Active:</span>{" "}
                {viewingTemplate.isActive ? "Yes" : "No"}
              </div>
            </div>
            {viewingTemplate.reviewNotes && (
              <div className="rounded border border-secondary-200 bg-secondary-50 p-3 text-sm">
                <span className="font-medium text-secondary-700">
                  Review notes:
                </span>{" "}
                {viewingTemplate.reviewNotes}
              </div>
            )}
            <div>
              <label className="mb-1 block text-sm font-medium text-secondary-700">
                Content
              </label>
              <pre className="max-h-96 overflow-x-auto whitespace-pre-wrap rounded-lg border border-secondary-200 bg-secondary-50 p-4 text-sm text-secondary-800">
                {viewingTemplate.content}
              </pre>
            </div>
          </div>
        </Modal>
      )}

      {/* Diff Modal */}
      {diffData && (
        <Modal
          onClose={() => setDiffData(null)}
          title={`Diff: v${diffData.from.version} vs v${diffData.to.version}`}
        >
          <div className="space-y-4">
            <div className="flex items-center gap-4 text-sm">
              <div>
                <span className="font-medium">From:</span>{" "}
                {diffData.from.name} v{diffData.from.version}
                <LabelBadge label={diffData.from.label} />
              </div>
              <ArrowsRightLeftIcon className="h-4 w-4 text-secondary-400" />
              <div>
                <span className="font-medium">To:</span> {diffData.to.name} v
                {diffData.to.version}
                <LabelBadge label={diffData.to.label} />
              </div>
            </div>
            <div className="grid grid-cols-3 gap-4 text-center text-sm">
              <div className="rounded bg-green-50 p-2">
                <div className="font-medium text-green-700">
                  +{diffData.diff.added.length}
                </div>
                <div className="text-xs text-green-600">Added</div>
              </div>
              <div className="rounded bg-red-50 p-2">
                <div className="font-medium text-red-700">
                  -{diffData.diff.removed.length}
                </div>
                <div className="text-xs text-red-600">Removed</div>
              </div>
              <div className="rounded bg-secondary-50 p-2">
                <div className="font-medium text-secondary-700">
                  {diffData.diff.unchanged}
                </div>
                <div className="text-xs text-secondary-600">Unchanged</div>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="mb-1 block text-sm font-medium text-secondary-700">
                  v{diffData.from.version} (from)
                </label>
                <pre className="max-h-72 overflow-auto whitespace-pre-wrap rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-secondary-800">
                  {diffData.fromContent}
                </pre>
              </div>
              <div>
                <label className="mb-1 block text-sm font-medium text-secondary-700">
                  v{diffData.to.version} (to)
                </label>
                <pre className="max-h-72 overflow-auto whitespace-pre-wrap rounded-lg border border-green-200 bg-green-50 p-3 text-xs text-secondary-800">
                  {diffData.toContent}
                </pre>
              </div>
            </div>
          </div>
        </Modal>
      )}

      {/* Create/Edit Modal */}
      {showCreateModal && (
        <Modal
          onClose={() => {
            setShowCreateModal(false);
            setEditingTemplate(null);
            resetForm();
          }}
          title={
            editingTemplate ? "Edit Prompt Template" : "New Prompt Template"
          }
        >
          <div className="space-y-4">
            <div>
              <label className="mb-1 block text-sm font-medium text-secondary-700">
                Name
              </label>
              <input
                type="text"
                value={formData.name}
                onChange={(e) =>
                  setFormData((f) => ({ ...f, name: e.target.value }))
                }
                disabled={!!editingTemplate}
                placeholder="e.g. curator/system_child"
                className="w-full rounded-md border border-secondary-300 px-3 py-2 text-sm disabled:bg-secondary-100"
              />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-secondary-700">
                Content
              </label>
              <textarea
                value={formData.content}
                onChange={(e) =>
                  setFormData((f) => ({ ...f, content: e.target.value }))
                }
                rows={12}
                placeholder="Prompt content with {{variable}} placeholders..."
                className="w-full rounded-md border border-secondary-300 px-3 py-2 font-mono text-sm"
              />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="mb-1 block text-sm font-medium text-secondary-700">
                  Label
                </label>
                <select
                  value={formData.label}
                  onChange={(e) =>
                    setFormData((f) => ({ ...f, label: e.target.value }))
                  }
                  className="w-full rounded-md border border-secondary-300 px-3 py-2 text-sm"
                >
                  <option value="draft">Draft</option>
                  <option value="staging">Staging</option>
                  <option value="production">Production</option>
                  <option value="archived">Archived</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-sm font-medium text-secondary-700">
                  A/B Weight
                </label>
                <input
                  type="number"
                  value={formData.abWeight}
                  onChange={(e) =>
                    setFormData((f) => ({ ...f, abWeight: e.target.value }))
                  }
                  min="0"
                  max="100"
                  className="w-full rounded-md border border-secondary-300 px-3 py-2 text-sm"
                />
              </div>
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-secondary-700">
                Description / Changelog
              </label>
              <input
                type="text"
                value={formData.description}
                onChange={(e) =>
                  setFormData((f) => ({
                    ...f,
                    description: e.target.value,
                  }))
                }
                placeholder="What changed in this version?"
                className="w-full rounded-md border border-secondary-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="flex items-center gap-2">
              <input
                type="checkbox"
                id="isActive"
                checked={formData.isActive}
                onChange={(e) =>
                  setFormData((f) => ({
                    ...f,
                    isActive: e.target.checked,
                  }))
                }
                className="rounded border-secondary-300"
              />
              <label htmlFor="isActive" className="text-sm text-secondary-700">
                Active
              </label>
            </div>
            <div className="flex justify-end gap-3 pt-2">
              <button
                onClick={() => {
                  setShowCreateModal(false);
                  setEditingTemplate(null);
                  resetForm();
                }}
                className="rounded-lg border border-secondary-300 px-4 py-2 text-sm font-medium text-secondary-700 hover:bg-secondary-50"
              >
                Cancel
              </button>
              <button
                onClick={handleSave}
                disabled={isSubmitting}
                className="rounded-lg bg-primary-600 px-4 py-2 text-sm font-medium text-white hover:bg-primary-700 disabled:opacity-50"
              >
                {isSubmitting
                  ? "Saving..."
                  : editingTemplate
                    ? "Update"
                    : "Create"}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}

// --- Sub-components ---

function LabelBadge({ label }: { label: string }) {
  return (
    <span
      className={`inline-flex items-center rounded px-2 py-0.5 text-xs font-medium ${LABEL_COLORS[label] || "bg-gray-100 text-gray-600"}`}
    >
      {label}
    </span>
  );
}

function ReviewStatusBadge({ status }: { status: string }) {
  return (
    <span
      className={`inline-flex items-center rounded px-2 py-0.5 text-xs font-medium ${REVIEW_STATUS_COLORS[status] || ""}`}
    >
      {status}
    </span>
  );
}

function VersionCard({
  template,
  diffSelectMode,
  onView,
  onEdit,
  onPromote,
  onClone,
  onDelete,
  onDiff,
  onSubmitReview,
  onApprove,
  onReject,
}: {
  template: PromptTemplate;
  diffSelectMode: boolean;
  onView: () => void;
  onEdit: () => void;
  onPromote: () => void;
  onClone: () => void;
  onDelete: () => void;
  onDiff: () => void;
  onSubmitReview: () => void;
  onApprove: () => void;
  onReject: () => void;
}) {
  const isPending = template.reviewStatus === "pending";
  const isApproved = template.reviewStatus === "approved";
  const isRejected = template.reviewStatus === "rejected";

  return (
    <div
      className={`rounded-lg border bg-white p-4 ${diffSelectMode ? "cursor-pointer hover:border-blue-400 hover:bg-blue-50" : "border-secondary-200"}`}
      onClick={diffSelectMode ? onDiff : undefined}
    >
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <span className="text-sm font-semibold text-secondary-700">
            v{template.version}
          </span>
          <LabelBadge label={template.label} />
          {template.reviewStatus && template.reviewStatus !== "none" && (
            <ReviewStatusBadge status={template.reviewStatus} />
          )}
          {!template.isActive && (
            <span className="text-xs text-red-500">(inactive)</span>
          )}
        </div>
        <div className="flex items-center gap-4 text-sm text-secondary-500">
          <span>{template.usageCount.toLocaleString()} uses</span>
          <span>wt: {template.abWeight}</span>
        </div>
      </div>
      {template.description && (
        <p className="mt-1 text-sm text-secondary-500">
          {template.description}
        </p>
      )}
      {template.reviewNotes && (
        <p className="mt-1 text-xs italic text-secondary-400">
          Review: {template.reviewNotes}
        </p>
      )}
      {!diffSelectMode && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button
            onClick={onView}
            className="inline-flex items-center gap-1 rounded border border-secondary-200 px-2 py-1 text-xs text-secondary-600 hover:text-primary-600"
            title="View content"
          >
            <EyeIcon className="h-3.5 w-3.5" /> View
          </button>
          <button
            onClick={onEdit}
            className="inline-flex items-center gap-1 rounded border border-secondary-200 px-2 py-1 text-xs text-secondary-600 hover:text-primary-600"
            title="Edit"
          >
            <PencilIcon className="h-3.5 w-3.5" /> Edit
          </button>
          {template.label !== "production" && !isPending && !isRejected && (
            <button
              onClick={onPromote}
              className="inline-flex items-center gap-1 rounded border border-green-200 px-2 py-1 text-xs text-green-600 hover:text-green-800"
              title="Promote to production"
            >
              <ArrowUpCircleIcon className="h-3.5 w-3.5" /> Promote
            </button>
          )}
          <button
            onClick={onClone}
            className="inline-flex items-center gap-1 rounded border border-secondary-200 px-2 py-1 text-xs text-secondary-600 hover:text-primary-600"
            title="Clone as new draft"
          >
            <DocumentDuplicateIcon className="h-3.5 w-3.5" /> Clone
          </button>
          <button
            onClick={onDiff}
            className="inline-flex items-center gap-1 rounded border border-indigo-200 px-2 py-1 text-xs text-indigo-600 hover:text-indigo-800"
            title="Compare with another version"
          >
            <ArrowsRightLeftIcon className="h-3.5 w-3.5" /> Diff
          </button>
          {/* Approval workflow */}
          {template.label === "draft" && !isPending && !isApproved && (
            <button
              onClick={onSubmitReview}
              className="inline-flex items-center gap-1 rounded border border-amber-200 px-2 py-1 text-xs text-amber-600 hover:text-amber-800"
              title="Submit for review"
            >
              <ClipboardDocumentCheckIcon className="h-3.5 w-3.5" /> Submit
              Review
            </button>
          )}
          {isPending && (
            <>
              <button
                onClick={onApprove}
                className="inline-flex items-center gap-1 rounded border border-emerald-200 px-2 py-1 text-xs text-emerald-600 hover:text-emerald-800"
                title="Approve"
              >
                <CheckCircleIcon className="h-3.5 w-3.5" /> Approve
              </button>
              <button
                onClick={onReject}
                className="inline-flex items-center gap-1 rounded border border-red-200 px-2 py-1 text-xs text-red-600 hover:text-red-800"
                title="Reject"
              >
                <XCircleIcon className="h-3.5 w-3.5" /> Reject
              </button>
            </>
          )}
          <button
            onClick={onDelete}
            className="inline-flex items-center gap-1 rounded border border-red-200 px-2 py-1 text-xs text-red-500 hover:text-red-700"
            title="Archive"
          >
            <TrashIcon className="h-3.5 w-3.5" /> Archive
          </button>
        </div>
      )}
    </div>
  );
}

function Modal({
  onClose,
  title,
  children,
}: {
  onClose: () => void;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50">
      <div className="mx-4 max-h-[90vh] w-full max-w-4xl overflow-y-auto rounded-xl bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-secondary-200 p-4">
          <h2 className="text-lg font-semibold text-secondary-900">{title}</h2>
          <button
            onClick={onClose}
            className="p-1 text-secondary-400 hover:text-secondary-600"
          >
            <XMarkIcon className="h-5 w-5" />
          </button>
        </div>
        <div className="p-4">{children}</div>
      </div>
    </div>
  );
}
