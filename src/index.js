/**
 * GitHub Action — Create Docker Hub Repository
 *
 * Checks whether a Docker Hub repository exists via the HEAD endpoint and,
 * if it does not, creates it via the POST endpoint.
 *
 * Inputs  → see action.yml
 * Outputs → created | already_existed | repository_url
 */

const core = require("@actions/core");
const { HttpClient, BearerCredentialHandler } = require("@actions/http-client");

// ─── Constants ───────────────────────────────────────────────────────────────

const DOCKERHUB_API = "https://hub.docker.com/v2";
const HUB_URL = "https://hub.docker.com";
const JWT_URL = `${DOCKERHUB_API}/users/login`;

// ─── Helpers ─────────────────────────────────────────────────────────────────

/**
 * Obtain a short-lived Docker Hub JWT using username + PAT.
 * @param {HttpClient} client - unauthenticated HTTP client
 * @param {string} username
 * @param {string} token - PAT or password
 * @returns {Promise<string>} JWT token
 */
async function getJwt(client, username, token) {
  core.debug(`Authenticating to Docker Hub as '${username}' …`);

  const response = await client.postJson(JWT_URL, {
    username,
    password: token,
  });

  if (response.statusCode !== 200) {
    throw new Error(
      `Docker Hub authentication failed — HTTP ${response.statusCode}. ` +
        `Check your DOCKERHUB_USERNAME and DOCKERHUB_TOKEN secrets.`
    );
  }

  const jwt = response.result && response.result.token;
  if (!jwt) {
    throw new Error(
      "Docker Hub returned a 200 but the response body contained no token. " +
        "This is unexpected — please open an issue."
    );
  }

  core.debug("Authentication successful.");
  return jwt;
}

/**
 * Check whether a repository already exists.
 *
 * Uses the HEAD endpoint for the tags list — a 200/404 tells us existence
 * without pulling any payload.
 *
 * @param {HttpClient} authClient - HTTP client with Bearer token pre-attached
 * @param {string} namespace
 * @param {string} repository
 * @returns {Promise<boolean>} true → exists, false → does not exist
 */
async function repositoryExists(authClient, namespace, repository) {
  const url = `${DOCKERHUB_API}/namespaces/${namespace}/repositories/${repository}/tags`;
  core.debug(`HEAD ${url}`);

  const response = await authClient.head(url);
  const status = response.message.statusCode;

  core.debug(`HEAD response status: ${status}`);

  if (status === 200) {
    return true;
  }

  if (status === 404) {
    return false;
  }

  // Any other status code is unexpected — surface it clearly.
  throw new Error(
    `Unexpected status code ${status} when checking repository existence. ` +
      `URL: ${url}`
  );
}

/**
 * Create a Docker Hub repository.
 *
 * @param {HttpClient} authClient - HTTP client with Bearer token pre-attached
 * @param {object} payload
 * @returns {Promise<object>} parsed response body
 */
async function createRepository(authClient, payload) {
  const url = `${DOCKERHUB_API}/namespaces/${payload.namespace}/repositories`;
  core.debug(`POST ${url}`);
  core.debug(`Payload: ${JSON.stringify(payload, null, 2)}`);

  const response = await authClient.postJson(url, payload);
  const status = response.statusCode;

  core.debug(`POST response status: ${status}`);

  // 201 = created, 200 = OK (some endpoints return 200)
  if (status === 201 || status === 200) {
    return response.result;
  }

  // 400 can include a useful message — surface it.
  const body = response.result
    ? JSON.stringify(response.result)
    : "(empty body)";

  throw new Error(
    `Failed to create Docker Hub repository — HTTP ${status}.\n` +
      `Response body: ${body}\n` +
      `Check that your PAT has Read/Write permissions and that the namespace '${payload.namespace}' is correct.`
  );
}

// ─── Main ────────────────────────────────────────────────────────────────────

async function run() {
  try {
    // ── 1. Read inputs ──────────────────────────────────────────────────────
    const username = core.getInput("dockerhub_username", { required: true });
    const pat = core.getInput("dockerhub_token", { required: true });
    const namespace = core.getInput("namespace", { required: true });
    const repository = core.getInput("repository", { required: true });
    const description = core.getInput("description");
    const fullDescription = core.getInput("full_description");
    const isPrivate = core.getInput("is_private").toLowerCase() === "true";
    const registry = core.getInput("registry") || "docker.io";

    core.info(`▶ Checking Docker Hub repository: ${namespace}/${repository}`);

    // ── 2. Authenticate — get JWT ───────────────────────────────────────────
    const unauthClient = new HttpClient("dockerhub-create-repo-action");
    const jwt = await getJwt(unauthClient, username, pat);

    // ── 3. Build an authenticated client ───────────────────────────────────
    const authClient = new HttpClient("dockerhub-create-repo-action", [
      new BearerCredentialHandler(jwt),
    ]);

    // ── 4. Check existence ──────────────────────────────────────────────────
    const exists = await repositoryExists(authClient, namespace, repository);

    const repoUrl = `${HUB_URL}/r/${namespace}/${repository}`;

    if (exists) {
      core.info(`✔ Repository '${namespace}/${repository}' already exists — nothing to do.`);

      core.setOutput("created", "false");
      core.setOutput("already_existed", "true");
      core.setOutput("repository_url", repoUrl);
      return;
    }

    // ── 5. Create the repository ────────────────────────────────────────────
    core.info(`✦ Repository '${namespace}/${repository}' does not exist — creating …`);

    const payload = {
      name: repository,
      namespace,
      description,
      full_description: fullDescription,
      registry,
      is_private: isPrivate,
    };

    await createRepository(authClient, payload);

    core.info(`✔ Repository created: ${repoUrl}`);

    core.setOutput("created", "true");
    core.setOutput("already_existed", "false");
    core.setOutput("repository_url", repoUrl);
  } catch (err) {
    core.setFailed(err.message);
  }
}

run();
