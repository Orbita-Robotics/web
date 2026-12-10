import os
import unittest
from unittest.mock import patch

os.environ["SUPABASE_URL"] = "https://unit-test.supabase.co"
os.environ["SUPABASE_KEY"] = "unit-test-publishable-key"
os.environ["FLASK_SECRET_KEY"] = "unit-test-session-secret"
os.environ["PYTHON_DOTENV_DISABLED"] = "1"
os.environ.pop("LEADER_INITIAL_PASSWORD", None)

import app as app_module


class DocumentAccessTests(unittest.TestCase):
    def setUp(self):
        app_module.app.config.update(TESTING=True)
        self.client = app_module.app.test_client()

    def test_document_api_rejects_anonymous_requests(self):
        response = self.client.get("/api/documents")
        self.assertEqual(response.status_code, 401)

    def test_private_file_download_rejects_anonymous_requests(self):
        response = self.client.get("/api/documents/private-id/file")
        self.assertEqual(response.status_code, 401)

    def test_legacy_upload_route_rejects_anonymous_requests(self):
        response = self.client.get("/uploads/private.pdf")
        self.assertEqual(response.status_code, 401)

    def test_document_api_rejects_unapproved_accounts(self):
        with self.client.session_transaction() as session:
            session["user_id"] = "pending-user"

        with patch.object(app_module, "current_account", return_value={
            "id": "pending-user",
            "is_approved": False,
            "is_leader": False,
        }):
            response = self.client.get("/api/documents")

        self.assertEqual(response.status_code, 403)
        self.assertIn(b"awaiting leader approval", response.data)

    def test_document_upload_requires_a_known_project(self):
        with self.client.session_transaction() as session:
            session["user_id"] = "approved-user"

        with patch.object(app_module, "current_account", return_value={
            "id": "approved-user",
            "is_approved": True,
            "is_leader": False,
        }):
            response = self.client.post("/api/documents", json={
                "title": "Project notes",
                "url": "https://example.com/notes",
                "type": "link",
                "project_id": "not-a-project",
            })

        self.assertEqual(response.status_code, 400)
        self.assertIn(b"Choose one of the listed projects", response.data)

    def test_document_page_is_available_to_approved_accounts(self):
        with self.client.session_transaction() as session:
            session["user_id"] = "approved-user"

        with patch.object(app_module, "current_account", return_value={
            "id": "approved-user",
            "is_approved": True,
            "is_leader": False,
        }):
            response = self.client.get("/documents")

        self.assertEqual(response.status_code, 200)
        self.assertIn(b"Document Hub", response.data)
        self.assertIn(b'id="uploadDialog"', response.data)
        self.assertIn(b'id="openUploadButton"', response.data)
        for project_name in (
            b"Mechanics",
            b"Electronics",
            b"Budget Humanoid Actuator",
            b"Software",
            b"Marketing",
            b"Xcuincle",
        ):
            self.assertIn(project_name, response.data)
        self.assertIn(b'id="formProject" required', response.data)

    def test_unapproved_user_gets_the_pending_screen(self):
        with self.client.session_transaction() as session:
            session["user_id"] = "pending-user"

        with patch.object(app_module, "current_account", return_value={
            "id": "pending-user",
            "is_approved": False,
            "is_leader": False,
        }):
            response = self.client.get("/documents")

        self.assertEqual(response.status_code, 403)
        self.assertIn(b"Approval pending", response.data)

    def test_signed_in_user_can_open_account_settings(self):
        with self.client.session_transaction() as session:
            session["user_id"] = "member-user"

        response = self.client.get("/settings")

        self.assertEqual(response.status_code, 200)
        self.assertIn(b"Change username", response.data)

    def test_root_serves_public_landing_page(self):
        response = self.client.get("/")

        self.assertEqual(response.status_code, 200)
        self.assertIn(b"Robotics in motion", response.data)
        self.assertIn(b'href="/login"', response.data)
        self.assertIn(b'href="/documents"', response.data)
        self.assertEqual(response.data.count(b"data-theme-toggle"), 2)

    def test_dashboard_uses_visual_overview_instead_of_tracker_widgets(self):
        response = self.client.get("/dashboard")

        self.assertEqual(response.status_code, 200)
        self.assertIn(b"Robotics in motion", response.data)
        for removed_widget in (
            b"Deadline Tracker",
            b"Open Project Hub",
            b"Development Timeline",
            b"Recent Activity",
        ):
            self.assertNotIn(removed_widget, response.data)
        self.assertEqual(response.data.count(b'class="project-tile"'), 3)
        for release in (b"Release 1", b"February", b"Release 2", b"March", b"Release 3", b"June"):
            self.assertIn(release, response.data)
        for removed_copy in (
            b"Many disciplines.",
            b"Explore the teams and workspaces shaping the ORBITA platform.",
            b"Independent work. Shared momentum.",
            b"ORBITA / HUMAN + MACHINE",
            b"and the people moving each discipline forward.",
        ):
            self.assertNotIn(removed_copy, response.data)

    def test_approved_user_sees_project_overview_at_root(self):
        with self.client.session_transaction() as session:
            session["user_id"] = "approved-user"
            session["is_approved"] = True

        response = self.client.get("/")

        self.assertEqual(response.status_code, 200)
        self.assertIn(b"Robotics in motion", response.data)

    def test_login_page_has_its_own_route(self):
        response = self.client.get("/login")

        self.assertEqual(response.status_code, 200)
        self.assertIn(b'id="loginForm"', response.data)


if __name__ == "__main__":
    unittest.main()
