# Blog Backend API

A comprehensive RESTful API for a blog platform with authentication, role-based access control, and a complete draft/approval workflow system.

## 🚀 Features

- **Authentication & Authorization**
  - JWT-based authentication
  - Role-based access control (User, Author, Admin)
  - Self-service role upgrade (User → Author)
  - Admin-managed role assignments

- **Article Management**
  - CRUD operations for articles
  - Draft and approval workflow
  - Edits to approved articles wait for review while the original stays online
  - Full-text search
  - Advanced filtering and sorting
  - Pagination support
  - Tag-based categorization

- **Security**
  - Input validation with Zod
  - Rate limiting (brute-force protection)
  - CORS configuration
  - Helmet security headers
  - Protected field filtering
  - XSS prevention

- **Logging & Monitoring**
  - Winston logger with colored output
  - File logging in production
  - Request logging with Morgan

## 📋 Table of Contents

- [Tech Stack](#tech-stack)
- [Getting Started](#getting-started)
- [Environment Variables](#environment-variables)
- [API Endpoints](#api-endpoints)
  - [Authentication](#authentication)
  - [Articles](#articles)
  - [Article Workflow](#article-workflow)
  - [Users](#users)
- [Article Status Workflow](#article-status-workflow)
- [Rate Limits](#rate-limits)
- [Error Responses](#error-responses)

## 🛠️ Tech Stack

- **Runtime:** Node.js 24
- **Framework:** Express.js 5.3.0
- **Database:** MongoDB (Mongoose 9.13.6)
- **Authentication:** JWT (jsonwebtoken 9.0.3)
- **Validation:** Zod 4.6.7
- **Security:** Helmet 8.1.0, express-rate-limit 8.7.6
- **Logging:** Winston 3.19.0, Morgan 1.12.1
- **Password Hashing:** bcryptjs 3.0.3

## 🏁 Getting Started

### Prerequisites

- Node.js 24 (declared under `engines` in `package.json`)
- MongoDB 4.4 or newer (local or Atlas)
- pnpm (recommended) or npm

### Installation

```bash
# Clone the repository
git clone <repository-url>
cd blog-backend

# Install dependencies
pnpm install

# Copy environment variables
cp .env.example .env

# Edit .env with your configuration
nano .env

# Start development server
pnpm dev
```

### Available Scripts

```bash
pnpm dev                 # Start development server with nodemon
pnpm start               # Start the server
pnpm test                # Run the API tests
pnpm test:curl           # Check every endpoint with curl
pnpm make-admin <email>  # Make a registered user an admin
pnpm fill-fields         # Fill in new fields of existing articles
pnpm placeholders add    # Add example users and articles
pnpm placeholders remove # Remove them again
```

### Creating the First Admin

Only an admin can promote users through the API, so a new database needs its first admin set up from the command line:

1. Register the account through [the API](#register-user).
2. Run the command with that account's email:

```bash
pnpm make-admin jane@example.com
# Database: blog on localhost:27017
# jane@example.com is now an admin.
```

It uses the same `MONGO_URI` as the app, from the environment or `.env`. Check the database it prints to be sure you changed the right one. The new role applies immediately, without logging in again.

If no user has that email, nothing is changed and the command exits with an error. It never creates users or changes passwords.

### Updating Existing Articles

Articles from before a field existed don't have it. After deploying a version with new fields, fill them in:

```bash
pnpm fill-fields          # Shows what would change, without changing anything
pnpm fill-fields --write  # Makes the changes
```

It fills in:

- `readingMinutes`, calculated from the text
- `publishedAt` of approved articles: the date of their review, or of their creation if there is none
- `language`: `en`, unless you name the articles in another language:

```bash
pnpm fill-fields --language de=first-slug,second-slug --language tr=third-slug
```

Check the languages before adding `--write`. Naming an article also changes a language it already has.

Run it right after deploying. Until then, older articles are missing when a list is filtered by language or date, and come last in public lists.

It uses the same `MONGO_URI` as the app and prints which database that is. Apart from languages you name, it only fills in what is missing. It can safely run again.

### Placeholder Content

`pnpm placeholders add` fills the database of the app with example users and articles in every status, including waiting and rejected changes. The approved ones are public right away. It needs an admin, who is recorded as the reviewer, and prints the password of the example users. `pnpm placeholders remove` deletes those users and all their articles, and nothing else.

### Running the Tests

`pnpm test` runs the whole suite against the real API with a temporary MongoDB database. It needs no `.env` file, secrets or running database. The first run downloads a MongoDB binary (about 90 MB) and caches it.

The same suite runs on GitHub for every pull request and every push to `main`.

`pnpm test:curl` checks every endpoint from the outside with curl, also against a temporary database. See [the curl testing guide](tests/curl/README.md), which explains how to try requests by hand too.

## 🔐 Environment Variables

Create a `.env` file in the root directory:

```env
# Server Configuration
PORT=5000
NODE_ENV=development

# Database
MONGO_URI=mongodb+srv://username:password@cluster.mongodb.net/database?retryWrites=true&w=majority

# JWT Authentication
JWT_SECRET=your_super_secret_jwt_key_change_this_in_production

# CORS Configuration (comma-separated)
ALLOWED_ORIGINS=http://localhost:3000,http://localhost:5173

# Optional: a pattern for more origins, such as Vercel previews. It must
# match the whole origin. Leave it unset to allow only ALLOWED_ORIGINS.
# ALLOWED_ORIGIN_PATTERN=https://mindvale-blog-frontend-[a-z0-9-]+-osmanshek-2009s-projects\.vercel\.app
```

## 📚 API Endpoints

Building a client? Start with the [frontend guide](docs/frontend-guide.md).

Base URL: `http://localhost:5000/api`

### Health

```http
GET /api/health
```

`200` with `{ "status": "ok" }` while the database is connected, otherwise `503` with `{ "status": "unavailable" }`. It has no rate limit, so the host can use it as its health check.

### Authentication

#### Register User

```http
POST /api/auth/register
```

**Body:**
```json
{
  "name": "John Doe",
  "email": "john@example.com",
  "password": "password123",
  "role": "user"  // Optional: "user" or "author" (default: "user")
}
```

**Password Rules:**
- At least 8 characters
- At most 72 bytes. Most characters are 1 byte, but accented letters are usually 2 and emoji 4 or more
- Not made only of spaces. Spaces around or inside a password are part of it

**Response (201):**
```json
{
  "message": "User registered successfully"
}
```

**Rate Limit:** 5 registrations per 15 minutes

---

#### Login

```http
POST /api/auth/login
```

**Body:**
```json
{
  "email": "john@example.com",
  "password": "password123"
}
```

**Response (200):**
```json
{
  "message": "Login successful",
  "token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
  "user": {
    "id": "507f1f77bcf86cd799439011",
    "name": "John Doe",
    "email": "john@example.com",
    "role": "author"
  }
}
```

**Rate Limit:** 5 failed logins per 15 minutes. Successful logins don't count.

---

#### Get My Account

```http
GET /api/auth/me
Authorization: Bearer <token>
```

**Response (200):**
```json
{
  "user": {
    "_id": "507f1f77bcf86cd799439011",
    "name": "John Doe",
    "email": "john@example.com",
    "role": "author",
    "createdAt": "2025-10-18T10:00:00.000Z",
    "updatedAt": "2025-10-18T10:00:00.000Z"
  }
}
```

**Note:** The ID is `_id` here but `id` in the login response.

---

### Articles

#### Get All Articles (Public)

```http
GET /api/articles
```

**Query Parameters:**
- `page` - Page number (default: 1)
- `limit` - Items per page (default: 10, max: 100)
- `search` - Search in title and description
- `tags` - Filter by tags (comma-separated)
- `language` - Filter by language (comma-separated), such as `en,de`
- `featured` - Filter featured articles (true/false)
- `author` - Filter by author ID (one ID)
- `startDate` - Filter by publish date (YYYY-MM-DD)
- `endDate` - Filter by publish date (YYYY-MM-DD)
- `sortBy` - Sort field (default: publishedAt): title, slug, description, featured, status, author, createdAt, updatedAt, submittedAt, reviewedAt or publishedAt. Any other value uses the default
- `order` - Sort order: asc/desc (default: desc)
- `status` - Filter by status (admin only): draft, pending, approved or rejected. For articles that aren't approved, the date filters and the default order use `createdAt`

An invalid `author`, `status`, `startDate` or `endDate`, or one given more than once, is a `400` with `errors`. The same applies to `GET /api/articles/my/articles`.

**Examples:**
```bash
# Basic pagination
GET /api/articles?page=2&limit=20

# Search articles
GET /api/articles?search=nodejs

# Filter by tags
GET /api/articles?tags=javascript,react

# Featured articles only
GET /api/articles?featured=true

# Date range
GET /api/articles?startDate=2025-01-01&endDate=2025-12-31

# Combined filters
GET /api/articles?search=tutorial&tags=nodejs&featured=true&page=1&limit=10&sortBy=publishedAt&order=desc
```

**Response (200):**
```json
{
  "data": [
    {
      "_id": "507f1f77bcf86cd799439011",
      "title": "Getting Started with Node.js",
      "slug": "getting-started-with-nodejs",
      "description": "A comprehensive guide to Node.js",
      "language": "en",
      "readingMinutes": 4,
      "tags": ["nodejs", "javascript", "tutorial"],
      "featured": false,
      "status": "approved",
      "author": {
        "_id": "507f1f77bcf86cd799439012",
        "name": "John Doe",
        "role": "author"
      },
      "publishedAt": "2025-10-19T09:00:00.000Z",
      "createdAt": "2025-10-18T10:00:00.000Z",
      "updatedAt": "2025-10-19T09:00:00.000Z"
    }
  ],
  "pagination": {
    "currentPage": 1,
    "totalPages": 5,
    "totalItems": 47,
    "itemsPerPage": 10,
    "hasNextPage": true,
    "hasPrevPage": false,
    "nextPage": 2,
    "prevPage": null
  }
}
```

**Note:** No list includes `markdown`, the full text. Get a single article for that. `readingMinutes` is how long it takes to read, at 200 words per minute.

**Note:** `publishedAt` is when the article was first approved. Later edits don't change it, and it is `null` for articles that were never approved.

**Note:** `author` is never `null`. If the account was deleted, it is `{ "name": "Former author" }`, without an `_id`.

**Note:** Public users only see approved articles. Admins can filter by status. The author's `email` is only included for admins, here and in the other article read endpoints below.

---

#### Get Article by Slug

```http
GET /api/articles/:slug
```

**Example:**
```bash
GET /api/articles/getting-started-with-nodejs
```

**Response (200):**
```json
{
  "_id": "507f1f77bcf86cd799439011",
  "title": "Getting Started with Node.js",
  "slug": "getting-started-with-nodejs",
  "description": "A comprehensive guide to Node.js",
  "markdown": "# Getting Started\n\nNode.js is...",
  "language": "en",
  "readingMinutes": 4,
  "tags": ["nodejs", "javascript"],
  "featured": false,
  "status": "approved",
  "author": {
    "_id": "507f1f77bcf86cd799439012",
    "name": "John Doe",
    "role": "author"
  },
  "publishedAt": "2025-10-19T09:00:00.000Z",
  "createdAt": "2025-10-18T10:00:00.000Z",
  "updatedAt": "2025-10-19T09:00:00.000Z"
}
```

---

#### Get Article by ID

```http
GET /api/articles/by-id/:id
```

Returns the same as Get Article by Slug. Send a token to read your own unapproved articles. Without access, both return `404`.

---

#### Get All Slugs

```http
GET /api/articles/slugs
```

**Response (200):** Approved articles only, not paginated
```json
[{ "_id": "507f1f77bcf86cd799439011", "slug": "getting-started-with-nodejs" }]
```

---

#### Get All Tags

```http
GET /api/articles/tags
```

**Response (200):** Each tag of the approved articles once
```json
["nodejs", "javascript"]
```

---

#### Get User's Articles

```http
GET /api/articles/user/:userId
```

**Query Parameters:** `page`, `limit`, `sortBy`, `order`

**Note:** Includes unapproved articles only for that author and admins, who get the newest by `createdAt` first. Everyone else gets the most recently published first.

**Example:**
```bash
GET /api/articles/user/507f1f77bcf86cd799439012?page=1&limit=10
```

---

#### Create Article (Author/Admin)

```http
POST /api/articles
Authorization: Bearer <token>
```

**Body:**
```json
{
  "title": "My New Article",
  "slug": "my-new-article",
  "description": "Article description here",
  "markdown": "# Article Content\n\nYour markdown content...",
  "tags": ["nodejs", "javascript"],
  "language": "en"  // Optional: two lowercase letters (default: "en")
}
```

**Response (201):**
```json
{
  "_id": "507f1f77bcf86cd799439011",
  "title": "My New Article",
  "slug": "my-new-article",
  "status": "draft",
  "author": {
    "_id": "507f1f77bcf86cd799439012",
    "name": "John Doe",
    "email": "john@example.com",
    "role": "author"
  },
  "createdAt": "2025-10-18T10:00:00.000Z",
  "updatedAt": "2025-10-18T10:00:00.000Z"
}
```

**Rate Limit:** 10 articles per hour

**Notes:**
- New articles always start with `status: "draft"`.
- `featured` is ignored here. An admin sets it by updating the article.
- Slugs can't be `slugs`, `tags`, `by-id`, `user`, `my` or `admin`, which are paths of their own.

---

#### Update Article (Author/Admin)

```http
PUT /api/articles/:id
Authorization: Bearer <token>
```

**Body:**
```json
{
  "title": "Updated Title",
  "description": "Updated description",
  "tags": ["nodejs", "express"]
}
```

**Response (200):** Updated article object

**Response (202):** The author edited an approved article, so the changes wait for an admin. The live article is returned unchanged, with the waiting changes next to it:
```json
{
  "_id": "507f1f77bcf86cd799439011",
  "title": "Original Title",
  "status": "approved",
  "pendingChanges": {
    "changes": { "title": "Updated Title" },
    "revision": "0b8f0c52-3f0e-4a53-9d0c-0c4d4b1f7a11",
    "status": "pending",
    "submittedAt": "2025-10-18T12:00:00.000Z"
  }
}
```

**Notes:**
- Authors can only update their own articles. Admins can update any article, and their edits go live immediately.
- Editing again updates the same waiting changes. Only fields that differ from the live article are kept, so sending a field's live value takes it out. If nothing is left to review, the response is `200` without `pendingChanges`. An edit form should therefore start from the waiting values.
- `409` means the article changed during the edit. Nothing was saved, so load it again and retry.
- When an admin edits an article whose author has changes waiting, the changes that the edit already made are dropped and the rest get a new `revision`. A review of the older revision is then refused with `409`.

**Protected Fields:** Cannot update `author`, `status`, `createdAt`, `updatedAt`, `_id`, `reviewedBy`, `reviewedAt`, `submittedAt`, `rejectionReason`, `pendingChanges`, `readingMinutes`, `publishedAt`. Authors can't change `featured` either: it is ignored in their edits.

---

#### Delete Article (Author/Admin)

```http
DELETE /api/articles/:id
Authorization: Bearer <token>
```

**Response (200):**
```json
{
  "message": "Article deleted successfully"
}
```

**Notes:**
- Authors can delete their own drafts, pending and rejected articles. A published article can only be deleted by an admin: for its author, the answer is `403`.

---

### Article Workflow

#### Get My Articles (Author)

```http
GET /api/articles/my/articles
Authorization: Bearer <token>
```

**Query Parameters:**
- `status` - Filter by status (draft, pending, approved, rejected)
- `page`, `limit` - Pagination
- `sortBy`, `order` - Sorting

**Examples:**
```bash
# Get all my articles
GET /api/articles/my/articles

# Get only drafts
GET /api/articles/my/articles?status=draft

# Get rejected articles with feedback
GET /api/articles/my/articles?status=rejected
```

**Response (200):**
```json
{
  "data": [
    {
      "_id": "507f1f77bcf86cd799439011",
      "title": "My Article",
      "status": "rejected",
      "rejectionReason": "Please fix the typos in paragraph 3",
      "reviewedBy": {
        "_id": "507f1f77bcf86cd799439013",
        "name": "Admin User"
      },
      "reviewedAt": "2025-10-18T11:00:00.000Z"
    }
  ],
  "pagination": { ... }
}
```

**Note:** `reviewedBy` includes the reviewer's `email` only for admins.

Approved articles include `pendingChanges` while changes are waiting or after they were rejected. Rejected changes have `status: "rejected"` with a `rejectionReason`, `reviewedAt` and `reviewedBy`. The author and admins also get `pendingChanges` when reading the article by slug or ID, and in the author's article list. Nobody else does.

---

#### Submit Article for Review (Author)

```http
POST /api/articles/:id/submit
Authorization: Bearer <token>
```

**Response (200):**
```json
{
  "message": "Article submitted for review",
  "article": {
    "_id": "507f1f77bcf86cd799439011",
    "title": "My Article",
    "status": "pending",
    "submittedAt": "2025-10-18T10:30:00.000Z"
  }
}
```

**Requirements:**
- Can only submit articles with status `draft` or `rejected`
- Must be the article owner

---

#### Withdraw Waiting Changes (Author)

```http
DELETE /api/articles/:id/pending-changes
Authorization: Bearer <token>
```

Discards the author's changes to an approved article while they wait for review. The live article is not affected.

**Response (200):**
```json
{
  "message": "Changes withdrawn",
  "article": { ... }
}
```

**Requirements:**
- Changes must be waiting for review, otherwise the response is `400`
- Must be the article owner

---

#### Get Pending Articles (Admin)

```http
GET /api/articles/admin/pending
Authorization: Bearer <token>
```

**Query Parameters:** page, limit, sortBy, order

**Response (200):**
```json
{
  "data": [
    {
      "_id": "507f1f77bcf86cd799439011",
      "title": "Article Title",
      "status": "pending",
      "reviewType": "new",
      "revision": "2025-10-18T10:00:00.000Z",
      "submittedAt": "2025-10-18T10:00:00.000Z",
      "author": {
        "_id": "507f1f77bcf86cd799439012",
        "name": "John Doe",
        "email": "john@example.com",
        "role": "author"
      }
    },
    {
      "_id": "507f1f77bcf86cd799439014",
      "title": "Current Title",
      "status": "approved",
      "reviewType": "changes",
      "revision": "0b8f0c52-3f0e-4a53-9d0c-0c4d4b1f7a11",
      "pendingChanges": {
        "changes": { "title": "Proposed Title" },
        "submittedAt": "2025-10-18T12:00:00.000Z",
        ...
      },
      ...
    }
  ],
  "pagination": { ... }
}
```

**Notes:**
- The full text is left out, also from `pendingChanges.changes`. Get the article by ID to review it. If only the text changed, `changes` is `{}`.
- `reviewType` is `new` for a new article and `changes` for changes to an approved one. For changes, the article's own fields are the current values and `pendingChanges.changes` has the proposed ones.
- Send `revision` back when approving or rejecting, so the review only applies to the version you saw.
- Sorted by submission date, newest first. Use `order=asc` for oldest first.

---

#### Approve Article (Admin)

```http
POST /api/articles/:id/approve
Authorization: Bearer <token>
```

Approves a new article, or applies the changes waiting for an approved one.

**Body:**
```json
{
  "revision": "0b8f0c52-3f0e-4a53-9d0c-0c4d4b1f7a11"
}
```

**Response (200):**
```json
{
  "message": "Article approved successfully",
  "article": {
    "_id": "507f1f77bcf86cd799439011",
    "title": "Article Title",
    "status": "approved",
    "publishedAt": "2025-10-18T11:00:00.000Z",
    "reviewedAt": "2025-10-18T11:00:00.000Z",
    "reviewedBy": {
      "_id": "507f1f77bcf86cd799439013",
      "name": "Admin User",
      "email": "admin@example.com"
    }
  }
}
```

**Requirements:**
- Article must have status `pending`, or have changes waiting for review
- `revision` comes from the review queue. It is required for changes and optional for new articles. Without it, a new article is approved as it is now, even if the author edited it after you looked
- Admin role required

**Errors:** `409` if the article was edited or reviewed since that `revision`, or if another article has taken the new slug. Nothing is changed in either case.

---

#### Reject Article (Admin)

```http
POST /api/articles/:id/reject
Authorization: Bearer <token>
```

**Body:**
```json
{
  "reason": "Please fix the following issues: 1) Grammar errors in intro, 2) Need more references, 3) Add code examples",
  "revision": "0b8f0c52-3f0e-4a53-9d0c-0c4d4b1f7a11"
}
```

**Response (200):**
```json
{
  "message": "Article rejected",
  "article": {
    "_id": "507f1f77bcf86cd799439011",
    "title": "Article Title",
    "status": "rejected",
    "rejectionReason": "Please fix the following issues...",
    "reviewedAt": "2025-10-18T11:00:00.000Z",
    "reviewedBy": {
      "_id": "507f1f77bcf86cd799439013",
      "name": "Admin User",
      "email": "admin@example.com"
    }
  }
}
```

**Requirements:**
- Article must have status `pending`, or have changes waiting for review
- Rejection reason required (10-500 characters)
- `revision` works as it does for approving, including the `409`
- Admin role required

---

### Users

#### Get All Users (Admin)

```http
GET /api/users
Authorization: Bearer <token>
```

**Response (200):**
```json
[
  {
    "_id": "507f1f77bcf86cd799439011",
    "name": "John Doe",
    "email": "john@example.com",
    "role": "author",
    "createdAt": "2025-10-18T10:00:00.000Z",
    "updatedAt": "2025-10-18T10:00:00.000Z"
  }
]
```

---

#### Get User by ID (Admin)

```http
GET /api/users/:id
Authorization: Bearer <token>
```

---

#### Delete User (Admin)

```http
DELETE /api/users/:id
Authorization: Bearer <token>
```

The user's approved articles stay online, with `{ "name": "Former author" }` as their `author`. Their drafts, pending and rejected articles are deleted, and so are changes to the approved ones that aren't live. If the request fails, send it again to finish.

Admins can't delete their own account here, so that an admin always remains.

**Rate Limit:** 50 role changes and deletions per admin per hour

---

#### Upgrade to Author (User)

```http
PUT /api/users/me/upgrade-to-author
Authorization: Bearer <token>
```

**Response (200):**
```json
{
  "message": "Successfully upgraded to author",
  "user": {
    "_id": "507f1f77bcf86cd799439011",
    "name": "John Doe",
    "email": "john@example.com",
    "role": "author"
  }
}
```

**Rate Limit:** 3 requests per account per hour

---

#### Update User Role (Admin)

```http
PUT /api/users/:id/role
Authorization: Bearer <token>
```

**Body:**
```json
{
  "role": "admin"
}
```

**Response (200):**
```json
{
  "message": "User role updated to admin",
  "user": {
    "_id": "507f1f77bcf86cd799439011",
    "name": "John Doe",
    "email": "john@example.com",
    "role": "admin"
  }
}
```

**Rate Limit:** 50 role changes and deletions per admin per hour

**Note:** Admins cannot change their own role.

---

## 🔄 Article Status Workflow

```
┌─────────┐
│  draft  │ ← Initial state when article is created
└────┬────┘
     │ Author submits
     ↓
┌──────────┐
│ pending  │ ← Awaiting admin review
└────┬─────┘
     │
     ├──→ Admin approves ──→ ┌──────────┐
     │                       │ approved │ ← Public article
     │                       └──────────┘
     │
     └──→ Admin rejects ──→ ┌──────────┐
                            │ rejected │ ← Author can revise
                            └────┬─────┘
                                 │ Author revises & resubmits
                                 ↓
                            ┌──────────┐
                            │ pending  │
                            └──────────┘
```

### Edits to Approved Articles

```
Author edits an approved article
     │
     ↓
┌─────────────────┐
│ changes waiting │ ← The original stays public
└────┬────────────┘
     │
     ├──→ Admin approves ───→ Changes go live
     ├──→ Admin rejects ────→ Author sees the reason and can edit again
     └──→ Author withdraws ─→ Changes are discarded
```

The article keeps the status `approved` throughout, and its current slug until a new one is approved. Edits by admins go live immediately.

### Status Descriptions

| Status | Visible To | Actions Available |
|--------|-----------|-------------------|
| **draft** | Author + Admin | Edit, Delete, Author: Submit |
| **pending** | Author + Admin | Edit, Delete, Admin: Approve/Reject |
| **approved** | Everyone | Edit (an author's edit waits for review), Admin: Delete |
| **rejected** | Author + Admin | View feedback, Edit, Delete, Author: Resubmit |

The author and admins can edit in every status. Authors can delete their articles until they are approved; after that only admins can.

---

## ⚡ Rate Limits

| Endpoint | Limit | Window |
|----------|-------|--------|
| Failed logins | 5 requests | 15 minutes |
| Registration | 5 requests | 15 minutes |
| Article Creation | 10 requests | 1 hour |
| Upgrade to author, per account | 3 requests | 1 hour |
| Role changes and user deletion, per admin | 50 requests | 1 hour |
| Reading articles, slugs and tags | 1,000 requests | 15 minutes |
| All other requests, together | 100 requests | 15 minutes |

Limits are per IP address, except the two that say otherwise. Successful logins don't count. Reading covers the lists of all articles and of one user's, single articles, slugs and tags, with or without a token. It doesn't count towards the 100 other requests. My articles and the review queue do. Failed requests count too, including an article that does not pass validation.

---

## ❌ Error Responses

All errors follow this format:

```json
{
  "success": false,
  "statusCode": 400,
  "message": "Error message here",
  "errors": [
    {
      "field": "email",
      "message": "Invalid email format"
    }
  ]
}
```

`errors` is only there when the request body, the query of an article list, or an ID or slug in the path is invalid.

A `500` always has the same `message`. The details are only in the server's logs.

### Common Status Codes

- `200` - Success
- `201` - Created
- `202` - Accepted (the changes are waiting for review)
- `400` - Bad Request (validation error, wrong email or password, email or slug already used, or an action the article's status does not allow)
- `401` - Unauthorized (no token or invalid token)
- `403` - Forbidden (insufficient permissions)
- `404` - Not Found
- `409` - Conflict (the article changed since you loaded it, or the slug in the changes being approved is taken)
- `429` - Too Many Requests (rate limit exceeded)
- `413` - Payload Too Large (a body over 512 KB)
- `500` - Internal Server Error

---

## 🔒 Security Features

- **JWT Authentication** - Token-based auth with 1-day expiration, signed and checked with HS256 only. The server doesn't start without `JWT_SECRET`, and warns if it is shorter than 32 characters
- **Password Hashing** - bcryptjs with 10 salt rounds
- **Rate Limiting** - Protection against brute-force attacks
- **CORS** - Configurable allowed origins
- **Helmet** - Security headers (XSS, clickjacking, etc.)
- **Input Validation** - Zod schemas for all inputs
- **Protected Fields** - Prevent modification of sensitive data
- **Role-Based Access Control** - Fine-grained permissions

---

## 📝 Example Usage Flow

### Complete Author Workflow

```bash
# 1. Register as author
POST /api/auth/register
{ "name": "Jane Doe", "email": "jane@example.com", "password": "secure123", "role": "author" }

# 2. Login
POST /api/auth/login
{ "email": "jane@example.com", "password": "secure123" }
# Save the token from response

# 3. Create draft article
POST /api/articles
Authorization: Bearer <token>
{ "title": "My First Post", "slug": "my-first-post", ... }

# 4. View my drafts
GET /api/articles/my/articles?status=draft
Authorization: Bearer <token>

# 5. Submit for review
POST /api/articles/:id/submit
Authorization: Bearer <token>

# 6. Check status
GET /api/articles/my/articles
Authorization: Bearer <token>
# Status will be "pending"

# 7. If rejected, view feedback
GET /api/articles/my/articles?status=rejected
Authorization: Bearer <token>
# See rejectionReason

# 8. Revise and resubmit
PUT /api/articles/:id
Authorization: Bearer <token>
{ "markdown": "Updated content..." }

POST /api/articles/:id/submit
Authorization: Bearer <token>
```

### Admin Review Workflow

```bash
# 1. Login as admin
POST /api/auth/login
{ "email": "admin@example.com", "password": "admin123" }

# 2. View pending articles
GET /api/articles/admin/pending
Authorization: Bearer <token>

# 3. Approve article, with the revision from the list
POST /api/articles/:id/approve
Authorization: Bearer <token>
{ "revision": "..." }

# OR reject with feedback
POST /api/articles/:id/reject
Authorization: Bearer <token>
{ "reason": "Please add more details in section 2", "revision": "..." }
```

---

## 🤝 Contributing

This project was built with assistance from Claude Code.

---

## 📄 License

ISC

---

## 🙋 Support

For issues or questions, please create an issue in the repository.
