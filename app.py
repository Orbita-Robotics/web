import io
import os
import json
import mimetypes
import urllib.parse
import uuid
from flask import Flask, render_template, request, jsonify, session, redirect, url_for, send_file, send_from_directory
from werkzeug.security import generate_password_hash, check_password_hash
from werkzeug.utils import secure_filename
from supabase import create_client, Client
from dotenv import load_dotenv

# Load environment variables from .env file
load_dotenv()

app = Flask(__name__)
app.secret_key = os.getenv("FLASK_SECRET_KEY")
if not app.secret_key:
    raise RuntimeError("FLASK_SECRET_KEY must be configured in the environment.")
app.config['UPLOAD_FOLDER'] = os.path.join(app.root_path, 'uploads')
app.config['MAX_CONTENT_LENGTH'] = 50 * 1024 * 1024
app.config['DOCUMENTS_FILE'] = os.path.join(app.root_path, 'project_documents.json')
app.config['DOCUMENTS_BUCKET'] = 'project-documents'
DOCUMENT_PROJECTS = {
    'mechanics': 'Mechanics',
    'electronics': 'Electronics',
    'budget-humanoid-actuator': 'Budget Humanoid Actuator',
    'software': 'Software',
    'marketing': 'Marketing',
    'xcuincle': 'Xcuincle',
}
os.makedirs(app.config['UPLOAD_FOLDER'], exist_ok=True)
app.config.update(
    SESSION_COOKIE_HTTPONLY=True,
    SESSION_COOKIE_SAMESITE='Lax',
)

# The publishable client is kept for the app's existing public project APIs.
url = (os.getenv("SUPABASE_URL") or "").strip()
key = (os.getenv("SUPABASE_KEY") or "").strip()
if not url or not key:
    raise RuntimeError("SUPABASE_URL and SUPABASE_KEY must be configured in the environment.")
supabase: Client = create_client(url, key)
supabase_admin = None


def load_documents():
    if not os.path.exists(app.config['DOCUMENTS_FILE']):
        return []
    try:
        with open(app.config['DOCUMENTS_FILE'], 'r', encoding='utf-8') as fh:
            return json.load(fh)
    except json.JSONDecodeError as exc:
        raise RuntimeError("project_documents.json contains invalid JSON.") from exc


def get_admin_client():
    """Return the server-only Supabase client used for protected data."""
    global supabase_admin
    service_key = (os.getenv("SUPABASE_SERVICE_ROLE_KEY") or "").strip()
    if not service_key:
        raise RuntimeError("SUPABASE_SERVICE_ROLE_KEY must be configured for protected account and document features.")
    if supabase_admin is None:
        supabase_admin = create_client(url, service_key)
    return supabase_admin


def valid_username(value):
    return (
        isinstance(value, str)
        and 1 <= len(value.strip()) <= 50
        and not any(ord(character) < 32 or ord(character) == 127 for character in value)
    )


def current_account():
    user_id = session.get('user_id')
    if not user_id:
        return None
    response = get_admin_client().table('users')\
        .select('id, username, role, is_approved, is_leader')\
        .eq('id', user_id).limit(1).execute()
    return response.data[0] if response.data else None


def require_approved_account():
    if session.get('guest') or not session.get('user_id'):
        return jsonify({"error": "Sign in with an approved account to access this resource."}), 401
    account = current_account()
    if account is None:
        session.clear()
        return jsonify({"error": "Account not found. Please sign in again."}), 401
    if not account.get('is_approved'):
        return jsonify({"error": "Your account is awaiting leader approval."}), 403
    return None


def require_leader_account():
    auth_error = require_approved_account()
    if auth_error:
        return auth_error
    account = current_account()
    if not account or not account.get('is_leader'):
        return jsonify({"error": "Leader authorization is required."}), 403
    return None


def bootstrap_initial_leader():
    """Create the first leader from private environment values, storing only a password hash."""
    initial_password = os.getenv("LEADER_INITIAL_PASSWORD")
    if not initial_password:
        return

    username = (os.getenv("LEADER_INITIAL_USERNAME") or "lead").strip()
    if not valid_username(username):
        raise RuntimeError("LEADER_INITIAL_USERNAME must contain 1 to 50 non-control characters.")

    client = get_admin_client()
    leaders = client.table('users').select('id').eq('is_leader', True).limit(1).execute()
    if leaders.data:
        return

    users = client.table('users').select('id, username').execute().data
    if any((user.get('username') or '').casefold() == username.casefold() for user in users):
        raise RuntimeError("The initial leader username already belongs to an account; choose a different LEADER_INITIAL_USERNAME.")

    try:
        client.table('users').insert({
            "username": username,
            "password_hash": generate_password_hash(initial_password),
            "role": "Leader",
            "is_approved": True,
            "is_leader": True,
        }).execute()
    except Exception:
        if not client.table('users').select('id').eq('is_leader', True).limit(1).execute().data:
            raise


def require_authenticated_user():
    """Return an error response when a guest or anonymous visitor mutates data."""
    if session.get('guest'):
        return jsonify({"error": "Guest mode is read-only. Log in to make changes."}), 403
    if 'user_id' not in session:
        return jsonify({"error": "Authentication required"}), 401
    return None


def document_json(row):
    return {
        "id": row.get('id'),
        "title": row.get('title'),
        "type": row.get('document_type') or 'other',
        "project_id": row.get('project_id'),
        "url": url_for('download_document', document_id=row['id']) if row.get('storage_path') else row.get('external_url'),
        "filename": row.get('filename'),
        "created_by": row.get('created_by_name') or 'Member',
        "created_at": row.get('created_at'),
        "can_delete": (
            str(row.get('created_by_id') or '') == str(session.get('user_id') or '')
            or bool(session.get('is_leader'))
        ),
    }


def migrate_legacy_documents():
    """Copy the existing local document index and files into private Supabase Storage once."""
    legacy_documents = load_documents()
    if not legacy_documents:
        return

    client = get_admin_client()
    bucket = client.storage.from_(app.config['DOCUMENTS_BUCKET'])
    existing_legacy_ids = {
        str(row.get('legacy_id'))
        for row in client.table('documents').select('legacy_id').execute().data
        if row.get('legacy_id') is not None
    }
    for legacy in legacy_documents:
        legacy_id = str(legacy.get('id', '')).strip()
        if not legacy_id:
            raise RuntimeError("A legacy document is missing its ID; repair project_documents.json before migration.")
        if legacy_id in existing_legacy_ids:
            continue

        old_url = (legacy.get('url') or '').strip()
        parsed = urllib.parse.urlparse(old_url)
        filename = None
        storage_path = None
        external_url = old_url
        content_type = None

        if parsed.path.startswith('/uploads/'):
            filename = secure_filename(os.path.basename(parsed.path))
            local_path = os.path.join(app.config['UPLOAD_FOLDER'], filename)
            if filename:
                content_type = mimetypes.guess_type(filename)[0] or 'application/octet-stream'
            if filename and os.path.isfile(local_path):
                storage_path = f"legacy/{uuid.uuid4().hex}/{filename}"
                with open(local_path, 'rb') as uploaded_file:
                    bucket.upload(storage_path, uploaded_file.read(), {
                        "content-type": content_type,
                        "upsert": "false",
                    })
            else:
                app.logger.warning("Legacy document %s references a missing local upload.", legacy_id)
            external_url = None
        elif parsed.scheme not in {'http', 'https'} or not parsed.netloc:
            raise RuntimeError(f"Legacy document {legacy_id} has an invalid URL.")

        try:
            migrated = client.table('documents').upsert({
                "legacy_id": legacy_id,
                "title": (legacy.get('title') or 'Untitled document')[:200],
                "external_url": external_url,
                "storage_path": storage_path,
                "filename": filename,
                "content_type": content_type,
                "document_type": legacy.get('type') or 'other',
                "project_id": str(legacy.get('project_id') or '') or None,
                "created_by_id": None,
                "created_by_name": legacy.get('created_by') or 'Member',
            }, on_conflict='legacy_id', ignore_duplicates=True).execute()
        except Exception:
            if storage_path:
                bucket.remove([storage_path])
            raise
        if not migrated.data and storage_path:
            bucket.remove([storage_path])
        existing_legacy_ids.add(legacy_id)


bootstrap_initial_leader()

# --- ROUTES ---

@app.route('/')
def route_home():
    if 'user_id' in session and not session.get('is_approved'):
        return redirect(url_for('route_pending'))
    return render_template('landing.html')


@app.route('/login')
def route_login():
    # If user is already logged in (cookie exists), send to dashboard
    if 'user_id' in session:
        destination = 'route_pending' if not session.get('is_approved') else 'route_dashboard'
        return redirect(url_for(destination))
    return render_template('login.html')


@app.route('/guest')
def route_guest():
    session.clear()
    session['guest'] = True
    session['username'] = 'Guest'
    session['role'] = 'Viewer'
    return redirect(url_for('route_dashboard'))

@app.route('/dashboard')
def route_dashboard():
    # Keep the old URL working while using the public project overview as the home.
    if 'user_id' in session and not session.get('is_approved'):
        return redirect(url_for('route_pending'))
    return render_template('landing.html')


# --- API ENDPOINTS (POST methods for sensitive data) ---

@app.route('/api/login', methods=['POST'])
def api_login():
    data = request.get_json(silent=True) or {}
    username_value = data.get('username')
    username = username_value.strip() if isinstance(username_value, str) else ''
    password = data.get('password')

    if not username or not isinstance(password, str) or not password:
        return jsonify({"error": "Missing credentials"}), 400

    # 1. Fetch user from Supabase
    response = get_admin_client().table('users').select('*').eq('username', username).execute()
    users = response.data

    if len(users) == 0:
        return jsonify({"error": "Invalid username or password"}), 401

    user = users[0]

    # 2. Check Hash & Salt (Werkzeug handles the salt automatically)
    if check_password_hash(user['password_hash'], password):
        # 3. Success! Set secure HTTP-only cookie
        session.clear()
        session['user_id'] = user['id']
        session['username'] = user['username']
        session['is_approved'] = bool(user.get('is_approved'))
        session['is_leader'] = bool(user.get('is_leader'))
        session['role'] = 'Leader' if user.get('is_leader') else user.get('role', 'Member')
        return jsonify({
            "message": "Login successful",
            "is_approved": session['is_approved'],
        }), 200
    else:
        return jsonify({"error": "Invalid username or password"}), 401

@app.route('/api/logout', methods=['POST'])
def api_logout():
    session.clear() # Deletes the cookie
    return jsonify({"message": "Logged out"}), 200


# --- TASK MANAGEMENT API ---

@app.route('/api/tasks', methods=['GET', 'POST'])
def api_tasks():
    if 'user_id' not in session:
        return jsonify({"error": "Unauthorized"}), 401

    user_id = session['user_id']

    # GET: Fetch all tasks for this user
    if request.method == 'GET':
        response = supabase.table('tasks').select('*').eq('user_id', user_id).order('created_at', desc=True).execute()
        return jsonify(response.data), 200

    # POST: Create a new task
    if request.method == 'POST':
        data = request.get_json()
        new_task = {
            "title": data.get("title"),
            "due_date": data.get("due_date", "Pending"),
            "user_id": user_id
        }
        response = supabase.table('tasks').insert(new_task).execute()
        return jsonify(response.data[0]), 201

@app.route('/api/tasks/<int:task_id>', methods=['PUT'])
def api_update_task(task_id):
    if 'user_id' not in session:
        return jsonify({"error": "Unauthorized"}), 401
    
    data = request.get_json()
    # Update the boolean 'completed' status
    response = supabase.table('tasks').update({"completed": data.get("completed")}).eq('id', task_id).execute()
    return jsonify(response.data[0]), 200

# --- SIGN UP ROUTES ---

@app.route('/signup')
def route_signup():
    # If already authenticated, redirect straight to the system core dashboard
    if 'user_id' in session:
        destination = 'route_pending' if not session.get('is_approved') else 'route_dashboard'
        return redirect(url_for(destination))
    return render_template('signup.html')


@app.route('/api/signup', methods=['POST'])
def api_signup():
    try:
        data = request.get_json(silent=True) or {}
        username_value = data.get('username')
        username = username_value.strip() if isinstance(username_value, str) else ''
        password = data.get('password')

        if not valid_username(username) or not isinstance(password, str) or not password:
            return jsonify({"error": "Missing registration details"}), 400

        # 1. Check if the user identity already exists in Supabase
        client = get_admin_client()
        existing_users = client.table('users').select('id, username').execute().data
        if any((user.get('username') or '').casefold() == username.casefold() for user in existing_users):
            return jsonify({"error": "Username is already registered inside the Hub"}), 409

        # 2. Automatically cryptographically salt and hash the plaintext password
        hashed_pass = generate_password_hash(password)

        # 3. Insert record row straight into Supabase
        new_user = {
            "username": username,
            "password_hash": hashed_pass,
            "role": "Member",
            "is_approved": False,
            "is_leader": False,
        }\
        
        
        client.table('users').insert(new_user).execute()
        return jsonify({"message": "Account created and is awaiting leader approval."}), 201

    except Exception as e:
        # This prints the EXACT error to your Python terminal console logs
        print(f"CRITICAL SIGNUP ERROR: {str(e)}")
        return jsonify({"error": f"Backend Database Error: {str(e)}"}), 500
    

# ─── API WORKSPACE ROUTING HANDLERS FOR SYSTEM OPERATIONS ───

@app.route('/api/projects', methods=['GET'])
def get_projects_with_members():
    """Return all available projects so any visitor can browse the project hub."""
    try:
        response = supabase.table('projects')\
            .select('*, project_members(user_id, users(username))')\
            .execute()
        return jsonify(response.data), 200
    except Exception as err:
        print("Error fetching projects:", err)
        return jsonify({"error": str(err)}), 500

@app.route('/api/projects', methods=['POST'])
def create_new_project():
    if 'user_id' not in session:
        return jsonify({"error": "Unauthorized"}), 401

    data = request.get_json()
    creator_id  = str(session['user_id'])
    member_ids  = [str(m) for m in data.get('members', [])]

    # Creator is always first; no duplicates
    unique_members = [creator_id] + [m for m in member_ids if m != creator_id]

    base_payload = {
        "title":       data.get("title"),
        "description": data.get("description"),
        "start_date":  data.get("start_date"),
        "end_date":    data.get("end_date"),
    }

    try:
        # Try to store created_by (requires ALTER TABLE projects ADD COLUMN created_by UUID)
        try:
            proj_resp = supabase.table('projects')\
                .insert({**base_payload, "created_by": creator_id}).execute()
        except Exception:
            proj_resp = supabase.table('projects').insert(base_payload).execute()

        new_proj = proj_resp.data[0]

        junction_rows = [{"project_id": new_proj['id'], "user_id": m} for m in unique_members]
        supabase.table('project_members').insert(junction_rows).execute()

        return jsonify(new_proj), 201
    except Exception as err:
        print("Error creating project:", err)
        return jsonify({"error": str(err)}), 500
    

# ─── UPDATE AN EXISTING PROJECT ───
@app.route('/api/projects/<project_id>', methods=['PUT'])
def update_project(project_id):
    auth_error = require_authenticated_user()
    if auth_error:
        return auth_error
    data = request.get_json()

    raw_members = data.get('members', []) or []
    member_ids = []
    seen_ids = set()
    for member in raw_members:
        if member is None:
            continue
        if isinstance(member, dict):
            member = member.get('user_id') or member.get('id')
        if member is None:
            continue
        value = str(member).strip()
        if not value or value.lower() in {'null', 'none', '[object object]'}:
            continue
        if value not in seen_ids:
            member_ids.append(value)
            seen_ids.add(value)

    # Re-fetch created_by so the creator can never be removed from a project
    creator_id = None
    try:
        proj = supabase.table('projects').select('created_by').eq('id', project_id).execute()
        creator_id = str(proj.data[0].get('created_by') or '') if proj.data else None
    except Exception:
        pass
    if creator_id and creator_id not in member_ids:
        member_ids = [creator_id] + member_ids

    start_date = data.get("start_date")
    end_date = data.get("end_date")
    if start_date == "":
        start_date = None
    if end_date == "":
        end_date = None

    project_payload = {
        "title":       data.get("title"),
        "description": data.get("description"),
        "start_date":  start_date,
        "end_date":    end_date
    }

    try:
        supabase.table('projects').update(project_payload).eq('id', project_id).execute()
        supabase.table('project_members').delete().eq('project_id', project_id).execute()
        if member_ids:
            junction_rows = [{"project_id": project_id, "user_id": m_id} for m_id in member_ids]
            supabase.table('project_members').insert(junction_rows).execute()
        return jsonify({"message": "Project updated successfully"}), 200
    except Exception as err:
        print("Error updating project:", err)
        return jsonify({"error": str(err)}), 500

# ─── INJECT A NEW SUBTASK ───
@app.route('/api/projects/<project_id>/tasks', methods=['POST'])
def add_project_task(project_id):
    """Creates a new task and links it to the specific project ID"""
    auth_error = require_authenticated_user()
    if auth_error:
        return auth_error
    try:
        data = request.json
        members = data.get("members", [])
        
        # Grab the first assigned member if any were selected
        assigned_uid = members[0] if members else None
        
        # Build the exact data block for Supabase
        task_payload = {
            "project_id": project_id, # <--- THIS MUST MATCH THE FUNCTION PARAMETER
            "title": data.get("title"),
            "start_date": data.get("start_date"),
            "end_date": data.get("end_date"),
            "assigned_user_id": assigned_uid  # <--- Our new column!
        }
        
        response = supabase.table('project_tasks').insert(task_payload).execute()
        return jsonify(response.data[0]), 201
    except Exception as e:
        print("Error creating task:", e)
        return jsonify({"error": str(e)}), 500
    
@app.route('/api/users', methods=['GET'])
def get_all_active_users():
    """Fetches all platform accounts directly from the central user registry."""
    try:
        response = supabase.table('users').select('id, username').execute()
        return jsonify(response.data), 200
    except Exception as err:
        print("Error fetching active user list:", err)
        return jsonify({"error": str(err)}), 500


@app.route('/visualizer')
def route_visualizer():
    return render_template('visualizer.html')

@app.route('/settings')
def route_settings():
    if not session.get('user_id') or session.get('guest'):
        return redirect(url_for('route_login'))
    return render_template('settings.html')

@app.route('/pending')
def route_pending():
    if not session.get('user_id') or session.get('guest'):
        return redirect(url_for('route_login'))
    account = current_account()
    if account is None:
        session.clear()
        return redirect(url_for('route_login'))
    if account.get('is_approved'):
        session['is_approved'] = True
        return redirect(url_for('route_dashboard'))
    return render_template('pending.html')


@app.route('/documents')
def route_documents():
    if not session.get('user_id') or session.get('guest'):
        return redirect(url_for('route_login'))
    account = current_account()
    if account is None:
        session.clear()
        return redirect(url_for('route_login'))
    if not account.get('is_approved'):
        return render_template('pending.html'), 403
    return render_template('documents.html')

@app.route('/api/me', methods=['GET'])
def get_current_user():
    if not session.get('user_id') or session.get('guest'):
        return jsonify({"error": "Authentication required"}), 401
    account = current_account()
    if account is None:
        session.clear()
        return jsonify({"error": "Account not found"}), 401
    return jsonify({
        "id": account['id'],
        "username": account['username'],
        "is_approved": bool(account.get('is_approved')),
        "is_leader": bool(account.get('is_leader')),
    }), 200

@app.route('/api/me/username', methods=['PUT'])
def update_username():
    if not session.get('user_id') or session.get('guest'):
        return jsonify({"error": "Authentication required"}), 401

    data = request.get_json(silent=True) or {}
    username_value = data.get('username')
    if not isinstance(username_value, str):
        return jsonify({"error": "Enter a valid username."}), 400
    username = username_value.strip()
    current_password = data.get('current_password')
    if not valid_username(username):
        return jsonify({"error": "Username must be between 1 and 50 characters."}), 400
    if not isinstance(current_password, str) or not current_password:
        return jsonify({"error": "Enter your current password to confirm this change."}), 400

    client = get_admin_client()
    response = client.table('users').select('id, username, password_hash')\
        .eq('id', session['user_id']).limit(1).execute()
    if not response.data:
        session.clear()
        return jsonify({"error": "Account not found"}), 401
    user = response.data[0]
    if not check_password_hash(user['password_hash'], current_password):
        return jsonify({"error": "Current password is incorrect."}), 403

    users = client.table('users').select('id, username').execute().data
    if any(
        str(other['id']) != str(user['id'])
        and (other.get('username') or '').casefold() == username.casefold()
        for other in users
    ):
        return jsonify({"error": "That username is already in use."}), 409

    updated = client.table('users').update({"username": username}).eq('id', user['id']).execute()
    if not updated.data:
        return jsonify({"error": "Could not update username."}), 500
    session['username'] = username
    return jsonify({"message": "Username updated.", "username": username}), 200

@app.route('/api/admin/users', methods=['GET'])
def list_users_for_leader():
    auth_error = require_leader_account()
    if auth_error:
        return auth_error
    response = get_admin_client().table('users')\
        .select('id, username, role, is_approved, is_leader')\
        .order('username').execute()
    return jsonify(response.data), 200

@app.route('/api/admin/users/<user_id>/approve', methods=['POST'])
def approve_user(user_id):
    auth_error = require_leader_account()
    if auth_error:
        return auth_error
    client = get_admin_client()
    target = client.table('users').select('id, is_leader').eq('id', user_id).limit(1).execute()
    if not target.data:
        return jsonify({"error": "Account not found."}), 404
    if target.data[0].get('is_leader'):
        return jsonify({"error": "Leader accounts are already authorized."}), 409
    updated = client.table('users').update({"is_approved": True}).eq('id', user_id).execute()
    if not updated.data:
        return jsonify({"error": "Could not approve this account."}), 500
    return jsonify({"message": "Account approved."}), 200


@app.route('/api/documents', methods=['GET'])
def api_documents_get():
    auth_error = require_approved_account()
    if auth_error:
        return auth_error
    try:
        migrate_legacy_documents()
        response = get_admin_client().table('documents').select(
            'id, title, document_type, project_id, external_url, storage_path, filename, created_by_id, created_by_name, created_at'
        ).order('created_at', desc=True).execute()
        result = jsonify([document_json(row) for row in response.data])
        result.headers['Cache-Control'] = 'private, no-store'
        return result, 200
    except Exception:
        app.logger.exception("Unable to load private project documents.")
        return jsonify({"error": "Document hub is not configured. Check the Supabase migration and server credentials."}), 500


@app.route('/api/documents', methods=['POST'])
def api_documents_post():
    auth_error = require_approved_account()
    if auth_error:
        return auth_error

    account = current_account()
    if not account or not account.get('is_approved'):
        return jsonify({"error": "An approved account is required."}), 403

    storage_path = None
    try:
        if request.mimetype == 'multipart/form-data' or 'file' in request.files:
            title = (request.form.get('title') or '').strip()
            external_url = (request.form.get('url') or '').strip()
            project_id = (request.form.get('project_id') or '').strip() or None
            document_type = (request.form.get('type') or 'other').strip()
            uploaded = request.files.get('file')
        else:
            data = request.get_json(silent=True) or {}
            title_value = data.get('title')
            url_value = data.get('url')
            project_value = data.get('project_id')
            type_value = data.get('type')
            title = title_value.strip() if isinstance(title_value, str) else ''
            external_url = url_value.strip() if isinstance(url_value, str) else ''
            project_id = str(project_value).strip() if project_value is not None else None
            project_id = project_id or None
            document_type = type_value.strip() if isinstance(type_value, str) else 'link'
            uploaded = None

        if not title or len(title) > 200:
            return jsonify({"error": "Title must be between 1 and 200 characters."}), 400
        if document_type not in {'pdf', 'document', 'spreadsheet', 'presentation', 'other', 'link'}:
            return jsonify({"error": "Choose a supported document type."}), 400
        if project_id not in DOCUMENT_PROJECTS:
            return jsonify({"error": "Choose one of the listed projects."}), 400

        filename = None
        content_type = None
        if uploaded and uploaded.filename:
            filename = secure_filename(uploaded.filename)
            extension = os.path.splitext(filename)[1].lower()
            allowed_extensions = {
                '.pdf', '.doc', '.docx', '.odt', '.rtf', '.txt',
                '.xls', '.xlsx', '.ods', '.csv', '.ppt', '.pptx', '.odp',
            }
            if not filename or extension not in allowed_extensions:
                return jsonify({"error": "Upload a PDF, Word, Excel, PowerPoint, OpenDocument, CSV, or text file."}), 400
            file_bytes = uploaded.read()
            if not file_bytes:
                return jsonify({"error": "The selected file is empty."}), 400
            content_type = mimetypes.guess_type(filename)[0] or 'application/octet-stream'
            storage_path = f"{uuid.uuid4().hex}/{filename}"
            get_admin_client().storage.from_(app.config['DOCUMENTS_BUCKET']).upload(
                storage_path,
                file_bytes,
                {"content-type": content_type, "upsert": "false"},
            )
            external_url = None
        elif external_url:
            parsed_url = urllib.parse.urlparse(external_url)
            if parsed_url.scheme != 'https' or not parsed_url.netloc:
                return jsonify({"error": "Use a valid HTTPS link to the document."}), 400
        else:
            return jsonify({"error": "Provide a document link or upload a file."}), 400

        payload = {
            "title": title,
            "external_url": external_url,
            "storage_path": storage_path,
            "filename": filename,
            "content_type": content_type,
            "document_type": document_type,
            "project_id": project_id,
            "created_by_id": str(account['id']),
            "created_by_name": account['username'],
        }
        try:
            result = get_admin_client().table('documents').insert(payload).execute()
        except Exception:
            if storage_path:
                get_admin_client().storage.from_(app.config['DOCUMENTS_BUCKET']).remove([storage_path])
            raise
        if not result.data:
            raise RuntimeError("Supabase did not return the saved document.")
        return jsonify(document_json(result.data[0])), 201
    except Exception:
        app.logger.exception("Unable to save private project document.")
        return jsonify({"error": "Could not save the document. Check the Supabase setup and try again."}), 500


@app.route('/api/documents/<document_id>', methods=['DELETE'])
def api_documents_delete(document_id):
    auth_error = require_approved_account()
    if auth_error:
        return auth_error
    try:
        client = get_admin_client()
        response = client.table('documents').select(
            'id, storage_path, created_by_id'
        ).eq('id', document_id).limit(1).execute()
        if not response.data:
            return jsonify({"error": "Document not found."}), 404
        doc = response.data[0]
        account = current_account()
        if str(doc.get('created_by_id') or '') != str(account['id']) and not account.get('is_leader'):
            return jsonify({"error": "Only the uploader or a leader can delete this document."}), 403
        if doc.get('storage_path'):
            client.storage.from_(app.config['DOCUMENTS_BUCKET']).remove([doc['storage_path']])
        client.table('documents').delete().eq('id', document_id).execute()
        return jsonify({"message": "Document deleted."}), 200
    except Exception:
        app.logger.exception("Unable to delete private project document.")
        return jsonify({"error": "Could not delete the document."}), 500


@app.route('/api/documents/<document_id>/file', methods=['GET'])
def download_document(document_id):
    auth_error = require_approved_account()
    if auth_error:
        return auth_error
    try:
        client = get_admin_client()
        response = client.table('documents').select(
            'storage_path, filename, content_type'
        ).eq('id', document_id).limit(1).execute()
        if not response.data or not response.data[0].get('storage_path'):
            return jsonify({"error": "Document file not found."}), 404
        doc = response.data[0]
        file_bytes = client.storage.from_(app.config['DOCUMENTS_BUCKET']).download(doc['storage_path'])
        content_type = doc.get('content_type') or 'application/octet-stream'
        response = send_file(
            io.BytesIO(file_bytes),
            mimetype=content_type,
            as_attachment=content_type != 'application/pdf',
            download_name=doc.get('filename') or 'document',
        )
        response.headers['X-Content-Type-Options'] = 'nosniff'
        response.headers['Cache-Control'] = 'private, no-store'
        return response
    except Exception:
        app.logger.exception("Unable to download private project document.")
        return jsonify({"error": "Could not download the document."}), 500


@app.route('/uploads/<filename>')
def download_step_file(filename):
    auth_error = require_approved_account()
    if auth_error:
        return auth_error
    return send_from_directory(app.config['UPLOAD_FOLDER'], filename, as_attachment=True)


@app.route('/api/visualizer/upload', methods=['POST'])
def upload_step_file():
    auth_error = require_approved_account()
    if auth_error:
        return auth_error
    if 'file' not in request.files:
        return jsonify({"error": "No file selected"}), 400

    uploaded = request.files['file']
    if uploaded.filename == '':
        return jsonify({"error": "No file selected"}), 400

    ext = os.path.splitext(uploaded.filename)[1].lower()
    if ext not in {'.step', '.stp', '.STEP', '.STP'}:
        return jsonify({"error": "Only .step/.stp files are supported"}), 400

    filename = secure_filename(uploaded.filename)
    save_path = os.path.join(app.config['UPLOAD_FOLDER'], filename)
    uploaded.save(save_path)

    return jsonify({
        "name": filename,
        "size": os.path.getsize(save_path),
        "url": url_for('download_step_file', filename=filename, _external=True)
    }), 201


@app.route('/api/visualizer/files', methods=['GET'])
def list_step_files():
    auth_error = require_approved_account()
    if auth_error:
        return auth_error
    files = []
    for name in sorted(os.listdir(app.config['UPLOAD_FOLDER'])):
        full_path = os.path.join(app.config['UPLOAD_FOLDER'], name)
        if os.path.isfile(full_path):
            files.append({
                "name": name,
                "size": os.path.getsize(full_path),
                "url": url_for('download_step_file', filename=name, _external=True)
            })
    return jsonify(files), 200
    
# ─── DELETE AN ACTIVE SUBTASK ROW BY UUID ───
@app.route('/api/tasks/<task_id>', methods=['DELETE'])
def delete_task_node(task_id):
    """Deletes a specific subtask from the relational model database map."""
    auth_error = require_authenticated_user()
    if auth_error:
        return auth_error
    try:
        response = supabase.table('project_tasks').delete().eq('id', task_id).execute()
        if len(response.data) == 0:
            return jsonify({"error": "Task target node not found"}), 404
        return jsonify({"message": "Task node detached successfully", "deleted": response.data[0]}), 200
    except Exception as err:
        print("Error removing task engine node:", err)
        return jsonify({"error": str(err)}), 500
    

# ─── FETCH ONLY LOGGED-IN USER'S PROJECTS (FOR DASHBOARD) ───
@app.route('/api/my-projects', methods=['GET'])
def get_my_projects():
    """Fetches projects and tasks ONLY for the currently logged-in user."""
    # 1. Get the logged-in user's ID from the session
    user_id = session.get('user_id')
    if not user_id:
        return jsonify({"error": "You must be logged in to view your dashboard"}), 401

    try:
        # 2. Ask Supabase for a list of project IDs this user is a part of
        member_response = supabase.table('project_members').select('project_id').eq('user_id', user_id).execute()
        
        # Extract just the IDs into a list: ['proj-id-1', 'proj-id-2']
        project_ids = [row['project_id'] for row in member_response.data]
        
        # If the user is not in any projects, return an empty list safely
        if not project_ids:
            return jsonify([]), 200

        # 3. Fetch ONLY those specific projects, along with their tasks
        projects_response = supabase.table('projects')\
            .select('*, project_tasks(*)')\
            .in_('id', project_ids)\
            .execute()
            
        return jsonify(projects_response.data), 200

    except Exception as err:
        print("Error fetching user's projects:", err)
        return jsonify({"error": str(err)}), 500

# ─── BOM MANAGEMENT ROUTES ───
@app.route('/bom')
def bom_page():
    """Renders the BOM Management UI"""
    return render_template('bom.html')

@app.route('/api/projects/<project_id>/boms', methods=['GET', 'POST'])
def manage_project_boms(project_id):
    """Fetch all BOMs for a project, or create a new BOM"""
    if request.method == 'GET':
        try:
            # Fetch BOMs and all their materials
            res = supabase.table('boms').select('*, bom_materials(*)').eq('project_id', project_id).execute()
            return jsonify(res.data), 200
        except Exception as e:
            return jsonify({"error": str(e)}), 500
            
    if request.method == 'POST':
        auth_error = require_authenticated_user()
        if auth_error:
            return auth_error
        try:
            data = request.json
            payload = {"project_id": project_id, "name": data.get("name")}
            res = supabase.table('boms').insert(payload).execute()
            return jsonify(res.data[0]), 201
        except Exception as e:
            return jsonify({"error": str(e)}), 500

@app.route('/api/boms/<bom_id>/materials', methods=['POST'])
def add_bom_material(bom_id):
    """Add a new material to a BOM, matching the xlsx purchasing format."""
    auth_error = require_authenticated_user()
    if auth_error:
        return auth_error
    try:
        data = request.json
        qty        = int(round(float(data.get("quantity", 1))))
        unit_price = float(data.get("unit_price", 0))
        base_payload = {
            "bom_id":           bom_id,
            "product_name":     data.get("product_name"),
            "quantity":         qty,
            "unit_price":       unit_price,
            "mxn_total":        round(qty * unit_price, 4),
            "supplier_link":    data.get("supplier_link") or None,
            "tag":              data.get("category") or None,
            "original_currency": data.get("status") or None,
        }
        # quote_link / justification require new DB columns — fall back gracefully
        extended = {k: v for k, v in {
            "quote_link":   data.get("quote_link")   or None,
            "justification": data.get("justification") or None,
        }.items() if v is not None}
        try:
            res = supabase.table('bom_materials').insert({**base_payload, **extended}).execute()
        except Exception:
            res = supabase.table('bom_materials').insert(base_payload).execute()
        return jsonify(res.data[0]), 201
    except Exception as e:
        return jsonify({"error": str(e)}), 500

@app.route('/api/materials/<material_id>', methods=['DELETE', 'PUT'])
def manage_bom_material(material_id):
    """Delete or update a single BOM material row."""
    auth_error = require_authenticated_user()
    if auth_error:
        return auth_error
    if request.method == 'DELETE':
        try:
            supabase.table('bom_materials').delete().eq('id', material_id).execute()
            return jsonify({"message": "Deleted"}), 200
        except Exception as e:
            return jsonify({"error": str(e)}), 500

    # PUT — edit existing material
    try:
        data = request.json
        qty        = int(round(float(data.get("quantity", 1))))
        unit_price = float(data.get("unit_price", 0))
        base_payload = {
            "product_name":      data.get("product_name"),
            "quantity":          qty,
            "unit_price":        unit_price,
            "mxn_total":         round(qty * unit_price, 4),
            "supplier_link":     data.get("supplier_link") or None,
            "tag":               data.get("category") or None,
            "original_currency": data.get("status") or None,
        }
        extended = {k: v for k, v in {
            "quote_link":    data.get("quote_link")    or None,
            "justification": data.get("justification") or None,
        }.items() if v is not None}
        try:
            res = supabase.table('bom_materials').update({**base_payload, **extended}).eq('id', material_id).execute()
        except Exception:
            res = supabase.table('bom_materials').update(base_payload).eq('id', material_id).execute()
        return jsonify(res.data[0]), 200
    except Exception as e:
        return jsonify({"error": str(e)}), 500
    
# ─── RESOURCES & PAPER MANAGEMENT ROUTES ───
@app.route('/resources')
def resources_page():
    """Renders the Interactive Resources & Literature Tree UI"""
    return render_template('resources.html')

@app.route('/api/projects/<project_id>/papers', methods=['GET', 'POST', 'PUT', 'DELETE'])
def manage_papers(project_id):
    """Fetch all articles for a project, create a new one, or update an existing one."""
    if request.method == 'GET':
        try:
            res = supabase.table('Paper_information').select('*').eq('project_id', project_id).execute()
            return jsonify(res.data), 200
        except Exception as e:
            return jsonify({"error": str(e)}), 500

    if request.method == 'POST':
        auth_error = require_authenticated_user()
        if auth_error:
            return auth_error
        try:
            data = request.json
            payload = {
                "project_id": project_id,
                "index": data.get("index"),
                "title": data.get("title"),
                "summarize": data.get("summarize"),
                "link": data.get("link"),
                "proposal": data.get("proposal"),
                "advantages": data.get("advantages", []),
                "disadvantages": data.get("disadvantages", []),
                "idea": data.get("idea"),
                "relation": data.get("relation"),
                "generalities": data.get("generalities"),
                "examples": data.get("examples")
            }
            res = supabase.table('Paper_information').insert(payload).execute()
            return jsonify(res.data[0]), 201
        except Exception as e:
            return jsonify({"error": str(e)}), 500

    if request.method == 'PUT':
        if 'user_id' not in session:
            return jsonify({"error": "Unauthorized"}), 401
        try:
            data = request.json
            original_title = data.get('original_title')
            if not original_title:
                return jsonify({"error": "original_title required to identify the paper"}), 400
            payload = {
                "index":         data.get("index"),
                "title":         data.get("title"),
                "link":          data.get("link"),
                "summarize":     data.get("summarize"),
                "proposal":      data.get("proposal"),
                "advantages":    data.get("advantages", []),
                "disadvantages": data.get("disadvantages", []),
                "idea":          data.get("idea"),
                "relation":      data.get("relation"),
                "generalities":  data.get("generalities"),
                "examples":      data.get("examples")
            }
            res = (supabase.table('Paper_information')
                   .update(payload)
                   .eq('project_id', project_id)
                   .eq('title', original_title)
                   .execute())
            if not res.data:
                return jsonify({"error": "Paper not found"}), 404
            return jsonify(res.data[0]), 200
        except Exception as e:
            print("Error updating paper:", e)
            return jsonify({"error": str(e)}), 500

    if request.method == 'DELETE':
        if 'user_id' not in session:
            return jsonify({"error": "Unauthorized"}), 401
        try:
            data = request.json
            title = data.get('title')
            if not title:
                return jsonify({"error": "title required to identify the paper"}), 400
            supabase.table('Paper_information').delete().eq('project_id', project_id).eq('title', title).execute()
            return jsonify({"message": "Paper deleted"}), 200
        except Exception as e:
            print("Error deleting paper:", e)
            return jsonify({"error": str(e)}), 500

if __name__ == '__main__':
    app.run(host='0.0.0.0', port=1717, debug=True)