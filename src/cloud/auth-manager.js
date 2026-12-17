const { ipcMain, safeStorage } = require("electron");
const path = require("path");
const fs = require("fs");
const { resilientFetch } = require("../utils/network-fetch");

class AuthManager {
  constructor(userDataPath) {
    this.tokenFile = path.join(userDataPath, "auth_token.json");
    this.credsFile = path.join(userDataPath, "auth_creds.json");
    this.currentUser = null;
    this.token = null;
    // Laravel API server
    this.apiBase = "https://hbrowser.app/api/auth";
  }

  async init() {
    return this.loadToken();
  }

  loadToken() {
    try {
      if (fs.existsSync(this.tokenFile)) {
        const fileData = JSON.parse(fs.readFileSync(this.tokenFile, "utf8"));
        if (fileData.encrypted) {
          // Encrypted format
          if (!safeStorage.isEncryptionAvailable()) {
            console.warn(
              "[Auth] Token is encrypted but safeStorage is unavailable. Clearing token file.",
            );
            try {
              fs.unlinkSync(this.tokenFile);
            } catch (e) {
              console.warn("[Auth] Failed to clear unavailable encrypted token file:", e.message);
            }
            return false;
          }
          const buffer = Buffer.from(fileData.data, "hex");
          const decrypted = JSON.parse(safeStorage.decryptString(buffer));
          this.token = decrypted.token;
          this.currentUser = decrypted.user;
        } else {
          // Legacy plaintext format — migrate it to encrypted on next save
          this.token = fileData.token;
          this.currentUser = fileData.user;
          // Migrate to encrypted storage immediately
          this.saveToken(this.token, this.currentUser);
        }
        return true;
      }
    } catch (e) {
      console.warn(
        "[Auth] Failed to load auth token, clearing corrupted file:",
        e.message,
      );
      try {
        fs.unlinkSync(this.tokenFile);
      } catch (delErr) {
        console.warn("[Auth] Failed to delete corrupted token file:", delErr.message);
      }
    }
    return false;
  }

  saveToken(token, user) {
    try {
      this.token = token;
      this.currentUser = user;
      if (safeStorage.isEncryptionAvailable()) {
        const encrypted = safeStorage.encryptString(
          JSON.stringify({ token, user }),
        );
        fs.writeFileSync(
          this.tokenFile,
          JSON.stringify({ encrypted: true, data: encrypted.toString("hex") }),
        );
      } else {
        // Fallback: plaintext (no safeStorage support on this OS/desktop)
        fs.writeFileSync(this.tokenFile, JSON.stringify({ token, user }));
      }
      return true;
    } catch (e) {
      console.error("Failed to save auth token:", e);
      return false;
    }
  }

  // --- Secure Credential Storage ---

  saveCredentials(username, password) {
    if (!safeStorage.isEncryptionAvailable()) {
      console.warn("safeStorage is not available. Cannot auto-login.");
      return false;
    }
    try {
      const encryptedArgs = safeStorage.encryptString(
        JSON.stringify({ username, password }),
      );
      fs.writeFileSync(
        this.credsFile,
        JSON.stringify({
          data: encryptedArgs.toString("hex"),
        }),
      );
      return true;
    } catch (e) {
      console.error("Failed to save credentials:", e);
      return false;
    }
  }

  loadCredentials() {
    if (
      !safeStorage.isEncryptionAvailable() ||
      !fs.existsSync(this.credsFile)
    ) {
      return null;
    }
    try {
      const fileData = JSON.parse(fs.readFileSync(this.credsFile, "utf8"));
      const buffer = Buffer.from(fileData.data, "hex");
      const decryptedString = safeStorage.decryptString(buffer);
      return JSON.parse(decryptedString);
    } catch (e) {
      console.warn(
        "[Auth] Credentials file corrupted or undecryptable. Deleting to allow fresh login.",
        e.message,
      );
      try {
        fs.unlinkSync(this.credsFile);
      } catch (delErr) {
        console.warn("[Auth] Failed to delete corrupted credentials file:", delErr.message);
      }
      return null;
    }
  }

  async tryAutoLogin() {
    const creds = this.loadCredentials();
    if (!creds || !creds.username || !creds.password) {
      return false;
    }
    const result = await this.login(creds.username, creds.password);
    return result.success;
  }

  // --- End Secure Storage ---

  /**
   * Update user profile
   */
  async updateUser(data) {
    if (!this.token) throw new Error("Not authenticated");

    try {
      const response = await resilientFetch(`${this.apiBase}/user`, {
        method: "POST",
        cache: "no-store",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${this.token}`,
        },
        body: JSON.stringify(data),
      });

      const responseData = await response.json();

      if (!response.ok) {
        throw new Error(responseData.message || "Update failed");
      }

      // Update local user data if name changed
      if (responseData.user) {
        this.currentUser = {
          ...this.currentUser,
          ...responseData.user,
        };
      }

      return { success: true, user: responseData.user };
    } catch (error) {
      console.error("Update failed:", error.message);
      return {
        success: false,
        error: error.message || "Update failed",
      };
    }
  }

  logout() {
    this.token = null;
    this.currentUser = null;
    if (fs.existsSync(this.tokenFile)) {
      try {
        fs.unlinkSync(this.tokenFile);
      } catch (e) {
        console.warn("[Auth] Failed to delete token file on logout:", e.message);
      }
    }
    // Also clear credentials on explicit logout?
    // User asked to save them, but usually explicit logout implies "forget me".
    // However, user said "if session expire, auto login".
    // I will keep credentials until login fails or user explicitly clears them.
    // But standards suggest clearing on logout. I will clear them to avoid infinite loop of auto-logins if account is broken.
    if (fs.existsSync(this.credsFile)) {
      try {
        fs.unlinkSync(this.credsFile);
      } catch (e) {
        console.warn("[Auth] Failed to delete credentials file on logout:", e.message);
      }
    }
  }

  isAuthenticated() {
    return !!this.token;
  }

  getToken() {
    return this.token;
  }

  getUser() {
    return this.currentUser;
  }

  // --- API Calls ---

  async login(username, password) {
    try {
      const response = await resilientFetch(`${this.apiBase}/login`, {
        method: "POST",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Login failed");
      }

      this.saveToken(data.token, data.user);
      // Save credentials for auto-login
      this.saveCredentials(username, password);

      return { success: true, user: data.user };
    } catch (error) {
      return { success: false, error: error.message };
    }
  }

  async register(username, email, password) {
    try {
      const response = await resilientFetch(`${this.apiBase}/register`, {
        method: "POST",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, email, password }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Registration failed");
      }

      return { success: true };
    } catch (error) {
      return { success: false, error: error.message };
    }
  }
}

module.exports = AuthManager;
