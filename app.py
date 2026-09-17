import os
import json
import urllib.parse
from flask import Flask, render_template, request, jsonify, session, redirect, url_for, send_from_directory
from werkzeug.security import generate_password_hash, check_password_hash
from werkzeug.utils import secure_filename
from supabase import create_client, Client
from dotenv import load_dotenv

# Load environment variables from .env file
load_dotenv()

app = Flask(__name__)
# The secret key is used to cryptographically sign the browser cookies!
app.secret_key = os.getenv("FLASK_SECRET_KEY", "super-secret-default-key")
app.config['UPLOAD_FOLDER'] = os.path.join(app.root_path, 'uploads')
app.config['MAX_CONTENT_LENGTH'] = 50 * 1024 * 1024
app.config['DOCUMENTS_FILE'] = os.path.join(app.root_path, 'project_documents.json')
os.makedirs(app.config['UPLOAD_FOLDER'], exist_ok=True)

# Initialize Supabase Client
url: str = os.getenv("SUPABASE_URL")
key: str = os.getenv("SUPABASE_KEY")
supabase: Client = create_client(url, key)


def load_documents():
    if not os.path.exists(app.config['DOCUMENTS_FILE']):
        return []
    try:
        with open(app.config['DOCUMENTS_FILE'], 'r', encoding='utf-8') as fh:
            return json.load(fh)
    except Exception:
        return []


def save_documents(documents):
    with open(app.config['DOCUMENTS_FILE'], 'w', encoding='utf-8') as fh:
        json.dump(documents, fh, indent=2)


def require_authenticated_user():
    """Return an error response when a guest or anonymous visitor mutates data."""
    if session.get('guest'):
        return jsonify({"error": "Guest mode is read-only. Log in to make changes."}), 403
    if 'user_id' not in session:
        return jsonify({"error": "Authentication required"}), 401
    return None

# --- ROUTES ---

@app.route('/')
def route_login():
    # If user is already logged in (cookie exists), send to dashboard
    if 'user_id' in session:
        return redirect(url_for('route_dashboard'))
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
    # Open project hub for public browsing; users can sign in for account access.
    return render_template('index.html')


# --- API ENDPOINTS (POST methods for sensitive data) ---

@app.route('/api/login', methods=['POST'])
def api_login():
    data = request.get_json()
    username = data.get('username')
    password = data.get('password')

    if not username or not password:
        return jsonify({"error": "Missing credentials"}), 400

    # 1. Fetch user from Supabase
    response = supabase.table('users').select('*').eq('username', username).execute()
    users = response.data

    if len(users) == 0:
        return jsonify({"error": "Invalid username or password"}), 401

    user = users[0]

    # 2. Check Hash & Salt (Werkzeug handles the salt automatically)
    if check_password_hash(user['password_hash'], password):
        # 3. Success! Set secure HTTP-only cookie
        session.pop('guest', None)
        session['user_id'] = user['id']
        session['username'] = user['username']
        session['role'] = user.get('role', 'Member')
        return jsonify({"message": "Login successful"}), 200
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
        return redirect(url_for('route_dashboard'))
    return render_template('signup.html')


@app.route('/api/signup', methods=['POST'])
def api_signup():
    try:
        data = request.get_json()
        username = data.get('username')
        role = data.get('role', 'engineer')
        password = data.get('password')

        if not username or not password:
            return jsonify({"error": "Missing registration details"}), 400

        # 1. Check if the user identity already exists in Supabase
        check_user = supabase.table('users').select('id').eq('username', username).execute()
        if len(check_user.data) > 0:
            return jsonify({"error": "Username is already registered inside the Hub"}), 409

        # 2. Automatically cryptographically salt and hash the plaintext password
        hashed_pass = generate_password_hash(password)

        # 3. Insert record row straight into Supabase
        new_user = {
            "username": username,
            "password_hash": hashed_pass,
            "role": role
        }\
        
        
        supabase.table('users').insert(new_user).execute()
        return jsonify({"message": "User registered successfully"}), 201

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


@app.route('/documents')
def route_documents():
    return render_template('documents.html')


@app.route('/api/documents', methods=['GET'])
def api_documents_get():
    return jsonify(load_documents()), 200


@app.route('/api/documents', methods=['POST'])
def api_documents_post():
    auth_error = require_authenticated_user()
    if auth_error:
        return auth_error

    if request.mimetype == 'multipart/form-data' or 'file' in request.files:
        title = (request.form.get('title') or '').strip()
        url = (request.form.get('url') or '').strip()
        project_id = (request.form.get('project_id') or '').strip()
        doc_type = (request.form.get('type') or 'file').strip()
        uploaded = request.files.get('file')

        if not title:
            return jsonify({"error": "Title is required"}), 400

        if uploaded and uploaded.filename:
            filename = secure_filename(uploaded.filename)
            base_name, extension = os.path.splitext(filename)
            candidate = filename
            counter = 1
            while os.path.exists(os.path.join(app.config['UPLOAD_FOLDER'], candidate)):
                candidate = f"{base_name}_{counter}{extension}"
                counter += 1

            upload_path = os.path.join(app.config['UPLOAD_FOLDER'], candidate)
            uploaded.save(upload_path)
            url = url_for('download_step_file', filename=candidate, _external=True)
        elif not url:
            return jsonify({"error": "A file or document URL is required"}), 400

    else:
        data = request.get_json() or {}
        title = (data.get('title') or '').strip()
        url = (data.get('url') or '').strip()
        project_id = (data.get('project_id') or '').strip()
        doc_type = (data.get('type') or 'file').strip()

        if not title or not url:
            return jsonify({"error": "Title and valid URL are required"}), 400

    documents = load_documents()
    item = {
        "id": len(documents) + 1,
        "title": title,
        "url": url,
        "type": doc_type or 'file',
        "project_id": project_id,
        "created_by": session.get('username', 'guest')
    }
    documents.insert(0, item)
    save_documents(documents)
    return jsonify(item), 201


@app.route('/api/documents/<int:document_id>', methods=['DELETE'])
def api_documents_delete(document_id):
    auth_error = require_authenticated_user()
    if auth_error:
        return auth_error
    documents = load_documents()
    original_count = len(documents)
    filtered = []
    deleted_file = None

    for doc in documents:
        if doc.get('id') == document_id:
            deleted_file = doc.get('url')
            continue
        filtered.append(doc)

    if len(filtered) == original_count:
        return jsonify({"error": "Document not found"}), 404

    if deleted_file:
        try:
            parsed = urllib.parse.urlparse(deleted_file)
            filename = os.path.basename(parsed.path) if parsed.path else os.path.basename(deleted_file)
            if filename and filename not in {'.', ''}:
                file_path = os.path.join(app.config['UPLOAD_FOLDER'], filename)
                if os.path.exists(file_path):
                    os.remove(file_path)
        except Exception:
            pass

    save_documents(filtered)
    return jsonify({"message": "Document deleted"}), 200


@app.route('/uploads/<filename>')
def download_step_file(filename):
    return send_from_directory(app.config['UPLOAD_FOLDER'], filename, as_attachment=True)


@app.route('/api/visualizer/upload', methods=['POST'])
def upload_step_file():
    auth_error = require_authenticated_user()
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