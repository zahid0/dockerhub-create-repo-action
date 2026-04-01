/**
 * Unit tests for dockerhub-create-repo-action
 *
 * Run with:  npm test
 */

// ─── Mock @actions/core before requiring src ─────────────────────────────────
const mockCore = {
  getInput: jest.fn(),
  setOutput: jest.fn(),
  setFailed: jest.fn(),
  info: jest.fn(),
  debug: jest.fn(),
  warning: jest.fn(),
};
jest.mock("@actions/core", () => mockCore);

// ─── Mock @actions/http-client ───────────────────────────────────────────────
const mockHead = jest.fn();
const mockPostJson = jest.fn();

jest.mock("@actions/http-client", () => ({
  HttpClient: jest.fn().mockImplementation(() => ({
    head: mockHead,
    postJson: mockPostJson,
  })),
  BearerCredentialHandler: jest.fn(),
}));

// ─── Helpers ─────────────────────────────────────────────────────────────────

/** Reset all mocks and configure common input defaults */
function setupInputs(overrides = {}) {
  const defaults = {
    dockerhub_username: "testuser",
    dockerhub_token: "dckr_pat_test_token",
    namespace: "myorg",
    repository: "my-app",
    description: "Test repo",
    full_description: "Full description here",
    is_private: "false",
    registry: "docker.io",
  };

  const inputs = { ...defaults, ...overrides };
  mockCore.getInput.mockImplementation((key) => inputs[key] ?? "");
}

/** Simulate a successful JWT login response */
function mockJwtSuccess() {
  mockPostJson.mockResolvedValueOnce({
    statusCode: 200,
    result: { token: "mock-jwt-token" },
  });
}

// ─── Test suites ─────────────────────────────────────────────────────────────

describe("run()", () => {
  beforeEach(() => {
    jest.resetModules();
    jest.clearAllMocks();
  });

  // ── Authentication ─────────────────────────────────────────────────────────

  describe("authentication", () => {
    it("fails the action when Docker Hub returns non-200 on login", async () => {
      setupInputs();
      mockPostJson.mockResolvedValueOnce({ statusCode: 401, result: {} });

      await jest.isolateModulesAsync(async () => {
        await require("../src/index");
        await new Promise((r) => setImmediate(r));
      });

      expect(mockCore.setFailed).toHaveBeenCalledWith(
        expect.stringContaining("authentication failed")
      );
    });

    it("fails when the login response has no token field", async () => {
      setupInputs();
      mockPostJson.mockResolvedValueOnce({ statusCode: 200, result: {} });

      await jest.isolateModulesAsync(async () => {
        await require("../src/index");
        await new Promise((r) => setImmediate(r));
      });

      expect(mockCore.setFailed).toHaveBeenCalledWith(
        expect.stringContaining("no token")
      );
    });
  });

  // ── Repository already exists ──────────────────────────────────────────────

  describe("when the repository already exists", () => {
    it("sets created=false and already_existed=true without calling POST", async () => {
      setupInputs();
      mockJwtSuccess();

      // HEAD → 200 means repo exists
      mockHead.mockResolvedValueOnce({
        message: { statusCode: 200 },
      });

      await jest.isolateModulesAsync(async () => {
        await require("../src/index");
        await new Promise((r) => setImmediate(r));
      });

      expect(mockCore.setOutput).toHaveBeenCalledWith("created", "false");
      expect(mockCore.setOutput).toHaveBeenCalledWith("already_existed", "true");
      expect(mockCore.setOutput).toHaveBeenCalledWith(
        "repository_url",
        "https://hub.docker.com/r/myorg/my-app"
      );

      // POST should NOT have been called (only the login POST)
      expect(mockPostJson).toHaveBeenCalledTimes(1); // only login
    });
  });

  // ── Repository does not exist → create ────────────────────────────────────

  describe("when the repository does not exist", () => {
    it("calls the create endpoint and sets created=true", async () => {
      setupInputs();
      mockJwtSuccess();

      // HEAD → 404 means repo does not exist
      mockHead.mockResolvedValueOnce({
        message: { statusCode: 404 },
      });

      // POST → 201 success
      mockPostJson.mockResolvedValueOnce({
        statusCode: 201,
        result: { name: "my-app" },
      });

      await jest.isolateModulesAsync(async () => {
        await require("../src/index");
        await new Promise((r) => setImmediate(r));
      });

      expect(mockCore.setOutput).toHaveBeenCalledWith("created", "true");
      expect(mockCore.setOutput).toHaveBeenCalledWith("already_existed", "false");
      expect(mockCore.setOutput).toHaveBeenCalledWith(
        "repository_url",
        "https://hub.docker.com/r/myorg/my-app"
      );

      // Login POST + create POST = 2 calls
      expect(mockPostJson).toHaveBeenCalledTimes(2);
    });

    it("sends is_private=true when the input is 'true'", async () => {
      setupInputs({ is_private: "true" });
      mockJwtSuccess();

      mockHead.mockResolvedValueOnce({ message: { statusCode: 404 } });
      mockPostJson.mockResolvedValueOnce({ statusCode: 201, result: {} });

      await jest.isolateModulesAsync(async () => {
        await require("../src/index");
        await new Promise((r) => setImmediate(r));
      });

      const createCall = mockPostJson.mock.calls[1]; // [0] = login
      const payload = createCall[1];
      expect(payload.is_private).toBe(true);
    });

    it("fails the action when the create endpoint returns 4xx", async () => {
      setupInputs();
      mockJwtSuccess();

      mockHead.mockResolvedValueOnce({ message: { statusCode: 404 } });
      mockPostJson.mockResolvedValueOnce({
        statusCode: 400,
        result: { message: "invalid namespace" },
      });

      await jest.isolateModulesAsync(async () => {
        await require("../src/index");
        await new Promise((r) => setImmediate(r));
      });

      expect(mockCore.setFailed).toHaveBeenCalledWith(
        expect.stringContaining("HTTP 400")
      );
    });
  });

  // ── Unexpected HEAD status ─────────────────────────────────────────────────

  describe("edge cases", () => {
    it("fails the action on an unexpected HEAD status code", async () => {
      setupInputs();
      mockJwtSuccess();

      mockHead.mockResolvedValueOnce({ message: { statusCode: 500 } });

      await jest.isolateModulesAsync(async () => {
        await require("../src/index");
        await new Promise((r) => setImmediate(r));
      });

      expect(mockCore.setFailed).toHaveBeenCalledWith(
        expect.stringContaining("Unexpected status code 500")
      );
    });

    it("handles network errors gracefully", async () => {
      setupInputs();
      mockPostJson.mockRejectedValueOnce(new Error("ECONNREFUSED"));

      await jest.isolateModulesAsync(async () => {
        await require("../src/index");
        await new Promise((r) => setImmediate(r));
      });

      expect(mockCore.setFailed).toHaveBeenCalledWith("ECONNREFUSED");
    });
  });
});
