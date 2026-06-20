import { Router } from "express";
import { jiraController } from "./jira.controller.js";

const router = Router();

router.get("/test", jiraController.testConnection);
router.get("/projects", jiraController.listProjects);
router.get("/projects/:projectKey/issues", jiraController.listIssues);
router.get("/attachments/proxy", jiraController.proxyAttachment);
router.get("/issues/:issueKey", jiraController.getIssue);
router.post("/issues/bulk", jiraController.bulkGetIssues);
router.post("/issues", jiraController.createIssue);
router.post("/issues/bulk-create", jiraController.bulkCreateIssues);
router.post("/issues/bulk-delete", jiraController.bulkDeleteIssues);

export const jiraRoutes = router;
