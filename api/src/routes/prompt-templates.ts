// @ts-nocheck
/**
 * Prompt Templates CRUD + Analytics + Approval Workflow + Diff + Rollback + A/B
 *
 * Full prompt management system for versioned AI agent prompts.
 */
import express from "express";
import prisma from "../config/prisma.js";
import { authenticateUser } from "../middleware/auth.js";
import { requirePermission } from "../middleware/rbac.js";
import * as audit from "../services/audit-service.js";
import logger from "../utils/logger.js";

const log = logger.createLogger("PromptTemplatesRoute");
const router = express.Router();

// ── Helper: dynamic usage counts from prompt_template_usages ────────────────
async function getUsageCounts(): Promise<Record<string, number>> {
  try {
    const usages = await prisma.promptTemplateUsage.groupBy({
      by: ["templateId"],
      _count: { templateId: true },
    });
    const map: Record<string, number> = {};
    for (const u of usages) {
      map[u.templateId] = u._count.templateId;
    }
    return map;
  } catch {
    return {};
  }
}

// ── Helper: simple line-based diff ──────────────────────────────────────────
function computeDiff(
  oldText: string,
  newText: string,
): { added: string[]; removed: string[]; unchanged: number } {
  const oldLines = oldText.split("\n");
  const newLines = newText.split("\n");
  const added: string[] = [];
  const removed: string[] = [];
  let unchanged = 0;
  const oldSet = new Set(oldLines);
  const newSet = new Set(newLines);
  for (const line of oldLines) {
    if (!newSet.has(line)) removed.push(line);
    else unchanged++;
  }
  for (const line of newLines) {
    if (!oldSet.has(line)) added.push(line);
  }
  return { added, removed, unchanged };
}

// ═══════════════════════════════════════════════════════════════════════════════
// READ
// ═══════════════════════════════════════════════════════════════════════════════

// List all (with optional filters)
router.get(
  "/",
  authenticateUser,
  requirePermission("prompt_template:read"),
  async (req, res) => {
    try {
      const { name, label, isActive } = req.query;
      const where: any = {};
      if (name) where.name = { contains: name as string };
      if (label) where.label = label as string;
      if (isActive !== undefined) where.isActive = isActive === "true";

      const templates = await prisma.promptTemplate.findMany({
        where,
        orderBy: [{ name: "asc" }, { version: "desc" }],
      });

      const usageCounts = await getUsageCounts();
      const enriched = templates.map((t) => ({
        ...t,
        usageCount: usageCounts[t.id] ?? t.usageCount,
      }));

      res.json({ success: true, data: enriched, count: enriched.length });
    } catch (error) {
      log.error("Failed to fetch prompt templates", { error: error.message });
      res
        .status(500)
        .json({ error: "Internal server error", message: "Failed to fetch" });
    }
  },
);

// Unique names with latest version info
router.get(
  "/names",
  authenticateUser,
  requirePermission("prompt_template:read"),
  async (req, res) => {
    try {
      const templates = await prisma.promptTemplate.findMany({
        where: { isActive: true },
        orderBy: [{ name: "asc" }, { version: "desc" }],
      });
      const usageCounts = await getUsageCounts();
      const nameMap: Record<string, any> = {};
      for (const t of templates) {
        const dynamicUsage = usageCounts[t.id] ?? t.usageCount;
        if (!nameMap[t.name]) {
          nameMap[t.name] = {
            name: t.name,
            latestVersion: t.version,
            productionVersion: null,
            totalVersions: 0,
            totalUsage: 0,
          };
        }
        nameMap[t.name].totalVersions++;
        nameMap[t.name].totalUsage += dynamicUsage;
        if (t.label === "production" && !nameMap[t.name].productionVersion) {
          nameMap[t.name].productionVersion = t.version;
        }
      }
      res.json({ success: true, data: Object.values(nameMap) });
    } catch (error) {
      log.error("Failed to fetch prompt names", { error: error.message });
      res.status(500).json({ error: "Internal server error" });
    }
  },
);

// Analytics: dynamic usage + job outcome correlation
router.get(
  "/analytics",
  authenticateUser,
  requirePermission("prompt_template:read"),
  async (req, res) => {
    try {
      const templates = await prisma.promptTemplate.findMany({
        where: { isActive: true },
        orderBy: [{ name: "asc" }, { version: "desc" }],
        select: {
          id: true,
          name: true,
          version: true,
          label: true,
          abWeight: true,
          createdAt: true,
        },
      });
      const usageCounts = await getUsageCounts();
      const analytics: Record<string, any> = {};
      for (const t of templates) {
        const dynamicUsage = usageCounts[t.id] ?? 0;
        if (!analytics[t.name]) {
          analytics[t.name] = { name: t.name, totalUsage: 0, versions: [] };
        }
        analytics[t.name].totalUsage += dynamicUsage;
        analytics[t.name].versions.push({
          id: t.id,
          version: t.version,
          label: t.label,
          abWeight: t.abWeight,
          usageCount: dynamicUsage,
          createdAt: t.createdAt,
        });
      }
      res.json({ success: true, data: Object.values(analytics) });
    } catch (error) {
      log.error("Failed to fetch analytics", { error: error.message });
      res.status(500).json({ error: "Internal server error" });
    }
  },
);

// Fetch by name (runtime agent endpoint)
router.get(
  "/by-name/:name(*)",
  authenticateUser,
  requirePermission("prompt_template:read"),
  async (req, res) => {
    try {
      const { name } = req.params;
      const { label } = req.query;
      const candidates = await prisma.promptTemplate.findMany({
        where: {
          name,
          label: (label as string) || "production",
          isActive: true,
        },
        orderBy: { version: "desc" },
      });
      if (!candidates.length) {
        return res.status(404).json({ error: "Prompt not found" });
      }
      let selected;
      if (candidates.length === 1) {
        selected = candidates[0];
      } else {
        const totalWeight = candidates.reduce(
          (s, c) => s + c.abWeight,
          0,
        );
        let roll = Math.random() * totalWeight;
        for (const c of candidates) {
          roll -= c.abWeight;
          if (roll <= 0) {
            selected = c;
            break;
          }
        }
        if (!selected) selected = candidates[0];
      }
      res.json({ success: true, data: selected });
    } catch (error) {
      log.error("Failed to fetch by name", { error: error.message });
      res.status(500).json({ error: "Internal server error" });
    }
  },
);

// Get by ID
router.get(
  "/:id",
  authenticateUser,
  requirePermission("prompt_template:read"),
  async (req, res) => {
    try {
      const template = await prisma.promptTemplate.findUnique({
        where: { id: req.params.id },
      });
      if (!template)
        return res.status(404).json({ error: "Prompt template not found" });
      const usageCounts = await getUsageCounts();
      res.json({
        success: true,
        data: {
          ...template,
          usageCount: usageCounts[template.id] ?? template.usageCount,
        },
      });
    } catch (error) {
      log.error("Failed to fetch template", { error: error.message });
      res.status(500).json({ error: "Internal server error" });
    }
  },
);

// All versions of a name
router.get(
  "/versions/:name(*)",
  authenticateUser,
  requirePermission("prompt_template:read"),
  async (req, res) => {
    try {
      const versions = await prisma.promptTemplate.findMany({
        where: { name: req.params.name },
        orderBy: { version: "desc" },
      });
      const usageCounts = await getUsageCounts();
      const enriched = versions.map((v) => ({
        ...v,
        usageCount: usageCounts[v.id] ?? v.usageCount,
      }));
      res.json({ success: true, data: enriched, count: enriched.length });
    } catch (error) {
      log.error("Failed to fetch versions", { error: error.message });
      res.status(500).json({ error: "Internal server error" });
    }
  },
);

// Diff two versions
router.get(
  "/:id/diff",
  authenticateUser,
  requirePermission("prompt_template:read"),
  async (req, res) => {
    try {
      const { compareTo } = req.query;
      if (!compareTo) {
        return res
          .status(400)
          .json({ error: "compareTo query parameter required" });
      }
      const [a, b] = await Promise.all([
        prisma.promptTemplate.findUnique({ where: { id: req.params.id } }),
        prisma.promptTemplate.findUnique({
          where: { id: compareTo as string },
        }),
      ]);
      if (!a || !b)
        return res.status(404).json({ error: "Template(s) not found" });
      res.json({
        success: true,
        data: {
          from: {
            id: a.id,
            name: a.name,
            version: a.version,
            label: a.label,
          },
          to: {
            id: b.id,
            name: b.name,
            version: b.version,
            label: b.label,
          },
          diff: computeDiff(a.content, b.content),
          fromContent: a.content,
          toContent: b.content,
        },
      });
    } catch (error) {
      log.error("Failed to diff", { error: error.message });
      res.status(500).json({ error: "Internal server error" });
    }
  },
);

// A/B test results
router.get(
  "/ab-results/:name(*)",
  authenticateUser,
  requirePermission("prompt_template:read"),
  async (req, res) => {
    try {
      const versions = await prisma.promptTemplate.findMany({
        where: {
          name: req.params.name,
          label: "production",
          isActive: true,
        },
        orderBy: { version: "desc" },
      });
      if (!versions.length) {
        return res
          .status(404)
          .json({ error: "No production versions found" });
      }
      const usageCounts = await getUsageCounts();
      const results = versions.map((v) => ({
        id: v.id,
        version: v.version,
        abWeight: v.abWeight,
        usageCount: usageCounts[v.id] ?? 0,
      }));
      res.json({ success: true, data: { name: req.params.name, versions: results } });
    } catch (error) {
      log.error("Failed to fetch A/B results", { error: error.message });
      res.status(500).json({ error: "Internal server error" });
    }
  },
);

// ═══════════════════════════════════════════════════════════════════════════════
// WRITE
// ═══════════════════════════════════════════════════════════════════════════════

// Create
router.post(
  "/",
  authenticateUser,
  requirePermission("prompt_template:create"),
  async (req, res) => {
    try {
      const { name, content, description, label, isActive, abWeight, miscInfo } =
        req.body;
      if (!name || !content) {
        return res
          .status(400)
          .json({ error: "Name and content are required" });
      }
      const latest = await prisma.promptTemplate.findFirst({
        where: { name },
        orderBy: { version: "desc" },
        select: { version: true },
      });
      const nextVersion = (latest?.version || 0) + 1;
      const template = await prisma.promptTemplate.create({
        data: {
          name,
          version: nextVersion,
          content,
          description: description || null,
          label: label || "draft",
          isActive: isActive !== undefined ? isActive : true,
          abWeight: abWeight !== undefined ? parseInt(abWeight) : 100,
          miscInfo: miscInfo || null,
          createdBy: req.user?.id || null,
          updatedAt: new Date(),
        },
      });
      await audit.log(req.user?.id, "create", "prompt_template", template.id, {
        name: template.name,
        version: template.version,
      }, req);
      res.status(201).json({
        success: true,
        data: template,
        message: `Created (v${nextVersion})`,
      });
    } catch (error) {
      log.error("Failed to create", { error: error.message });
      res.status(500).json({ error: "Internal server error" });
    }
  },
);

// Update
router.put(
  "/:id",
  authenticateUser,
  requirePermission("prompt_template:update"),
  async (req, res) => {
    try {
      const existing = await prisma.promptTemplate.findUnique({
        where: { id: req.params.id },
      });
      if (!existing)
        return res.status(404).json({ error: "Not found" });

      const { content, description, label, isActive, abWeight, miscInfo } =
        req.body;
      const updateData: any = {
        updatedAt: new Date(),
        updatedBy: req.user?.id || null,
      };
      if (content !== undefined) updateData.content = content;
      if (description !== undefined) updateData.description = description;
      if (label !== undefined) updateData.label = label;
      if (isActive !== undefined) updateData.isActive = isActive;
      if (abWeight !== undefined) updateData.abWeight = parseInt(abWeight);
      if (miscInfo !== undefined) updateData.miscInfo = miscInfo;

      const updated = await prisma.promptTemplate.update({
        where: { id: req.params.id },
        data: updateData,
      });
      await audit.log(req.user?.id, "update", "prompt_template", req.params.id, {
        label: updated.label,
      }, req);
      res.json({ success: true, data: updated });
    } catch (error) {
      log.error("Failed to update", { error: error.message });
      res.status(500).json({ error: "Internal server error" });
    }
  },
);

// Promote
router.post(
  "/:id/promote",
  authenticateUser,
  requirePermission("prompt_template:update"),
  async (req, res) => {
    try {
      const template = await prisma.promptTemplate.findUnique({
        where: { id: req.params.id },
      });
      if (!template) return res.status(404).json({ error: "Not found" });
      if (template.reviewStatus === "pending" || template.reviewStatus === "rejected") {
        return res.status(400).json({
          error: `Cannot promote — review status is "${template.reviewStatus}"`,
        });
      }
      const { archiveOthers } = req.body;
      if (archiveOthers !== false) {
        await prisma.promptTemplate.updateMany({
          where: { name: template.name, label: "production", id: { not: req.params.id } },
          data: { label: "archived", updatedAt: new Date() },
        });
      }
      const promoted = await prisma.promptTemplate.update({
        where: { id: req.params.id },
        data: { label: "production", reviewStatus: "none", updatedAt: new Date() },
      });
      await audit.log(req.user?.id, "promote", "prompt_template", req.params.id, {
        name: promoted.name,
        version: promoted.version,
      }, req);
      res.json({ success: true, data: promoted });
    } catch (error) {
      log.error("Failed to promote", { error: error.message });
      res.status(500).json({ error: "Internal server error" });
    }
  },
);

// Clone
router.post(
  "/:id/clone",
  authenticateUser,
  requirePermission("prompt_template:create"),
  async (req, res) => {
    try {
      const source = await prisma.promptTemplate.findUnique({
        where: { id: req.params.id },
      });
      if (!source) return res.status(404).json({ error: "Not found" });
      const latest = await prisma.promptTemplate.findFirst({
        where: { name: source.name },
        orderBy: { version: "desc" },
        select: { version: true },
      });
      const nextVersion = (latest?.version || 0) + 1;
      const clone = await prisma.promptTemplate.create({
        data: {
          name: source.name,
          version: nextVersion,
          content: source.content,
          description: `Cloned from v${source.version}`,
          label: "draft",
          isActive: true,
          abWeight: 100,
          miscInfo: source.miscInfo,
          createdBy: req.user?.id || null,
          updatedAt: new Date(),
        },
      });
      await audit.log(req.user?.id, "clone", "prompt_template", clone.id, {
        clonedFrom: source.version,
      }, req);
      res.status(201).json({ success: true, data: clone });
    } catch (error) {
      log.error("Failed to clone", { error: error.message });
      res.status(500).json({ error: "Internal server error" });
    }
  },
);

// Rollback
router.post(
  "/rollback/:name(*)",
  authenticateUser,
  requirePermission("prompt_template:update"),
  async (req, res) => {
    try {
      const current = await prisma.promptTemplate.findFirst({
        where: { name: req.params.name, label: "production", isActive: true },
        orderBy: { version: "desc" },
      });
      if (!current) return res.status(404).json({ error: "No production version" });
      const previous = await prisma.promptTemplate.findFirst({
        where: {
          name: req.params.name,
          label: "archived",
          isActive: true,
          version: { lt: current.version },
        },
        orderBy: { version: "desc" },
      });
      if (!previous) return res.status(404).json({ error: "No previous version" });
      await prisma.promptTemplate.update({
        where: { id: current.id },
        data: { label: "archived", updatedAt: new Date() },
      });
      const restored = await prisma.promptTemplate.update({
        where: { id: previous.id },
        data: { label: "production", updatedAt: new Date() },
      });
      await audit.log(req.user?.id, "rollback", "prompt_template", restored.id, {
        demoted: `v${current.version}`,
        restored: `v${restored.version}`,
      }, req);
      res.json({ success: true, data: restored, message: `Rolled back to v${restored.version}` });
    } catch (error) {
      log.error("Failed to rollback", { error: error.message });
      res.status(500).json({ error: "Internal server error" });
    }
  },
);

// Submit for review
router.post(
  "/:id/submit-review",
  authenticateUser,
  requirePermission("prompt_template:update"),
  async (req, res) => {
    try {
      const t = await prisma.promptTemplate.findUnique({ where: { id: req.params.id } });
      if (!t) return res.status(404).json({ error: "Not found" });
      if (t.label === "production") return res.status(400).json({ error: "Already production" });
      const updated = await prisma.promptTemplate.update({
        where: { id: req.params.id },
        data: { reviewStatus: "pending", updatedAt: new Date(), updatedBy: req.user?.id },
      });
      await audit.log(req.user?.id, "submit_review", "prompt_template", req.params.id, {}, req);
      res.json({ success: true, data: updated });
    } catch (error) {
      log.error("Failed to submit review", { error: error.message });
      res.status(500).json({ error: "Internal server error" });
    }
  },
);

// Approve
router.post(
  "/:id/approve",
  authenticateUser,
  requirePermission("prompt_template:update"),
  async (req, res) => {
    try {
      const t = await prisma.promptTemplate.findUnique({ where: { id: req.params.id } });
      if (!t) return res.status(404).json({ error: "Not found" });
      if (t.reviewStatus !== "pending") return res.status(400).json({ error: "Not pending" });
      if (t.createdBy === req.user?.id) return res.status(403).json({ error: "Self-approval not allowed" });
      const approved = await prisma.promptTemplate.update({
        where: { id: req.params.id },
        data: {
          reviewStatus: "approved",
          approvedBy: req.user?.id,
          approvedAt: new Date(),
          reviewNotes: req.body.notes || null,
          updatedAt: new Date(),
          updatedBy: req.user?.id,
        },
      });
      await audit.log(req.user?.id, "approve", "prompt_template", req.params.id, {}, req);
      res.json({ success: true, data: approved });
    } catch (error) {
      log.error("Failed to approve", { error: error.message });
      res.status(500).json({ error: "Internal server error" });
    }
  },
);

// Reject
router.post(
  "/:id/reject",
  authenticateUser,
  requirePermission("prompt_template:update"),
  async (req, res) => {
    try {
      const t = await prisma.promptTemplate.findUnique({ where: { id: req.params.id } });
      if (!t) return res.status(404).json({ error: "Not found" });
      if (t.reviewStatus !== "pending") return res.status(400).json({ error: "Not pending" });
      const rejected = await prisma.promptTemplate.update({
        where: { id: req.params.id },
        data: {
          reviewStatus: "rejected",
          reviewNotes: req.body.notes || null,
          updatedAt: new Date(),
          updatedBy: req.user?.id,
        },
      });
      await audit.log(req.user?.id, "reject", "prompt_template", req.params.id, {}, req);
      res.json({ success: true, data: rejected });
    } catch (error) {
      log.error("Failed to reject", { error: error.message });
      res.status(500).json({ error: "Internal server error" });
    }
  },
);

// Soft delete (archive)
router.delete(
  "/:id",
  authenticateUser,
  requirePermission("prompt_template:delete"),
  async (req, res) => {
    try {
      const t = await prisma.promptTemplate.findUnique({ where: { id: req.params.id } });
      if (!t) return res.status(404).json({ error: "Not found" });
      await prisma.promptTemplate.update({
        where: { id: req.params.id },
        data: { isActive: false, label: "archived", updatedAt: new Date() },
      });
      await audit.log(req.user?.id, "delete", "prompt_template", req.params.id, {
        name: t.name,
        version: t.version,
      }, req);
      res.json({ success: true, message: "Archived" });
    } catch (error) {
      log.error("Failed to delete", { error: error.message });
      res.status(500).json({ error: "Internal server error" });
    }
  },
);

export default router;
