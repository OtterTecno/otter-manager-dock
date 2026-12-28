// ESM
import { verifyPassword } from '../repositories/user.repository.js';

export class AuthService {
  constructor(userRepository, sessionTtlMs) {
    this.userRepository = userRepository;
    this.sessionTtlMs = sessionTtlMs;
  }

  // TODO(security): Integrate OAuth2/OIDC and MFA for production multi-user deployments.
  async login(email, password) {
    const user = await this.userRepository.findByEmail(email);
    if (!user || !verifyPassword(password, user.passwordHash)) {
      return null;
    }

    const session = await this.userRepository.createSession(user.id, this.sessionTtlMs);
    return {
      session,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role
      }
    };
  }

  async getSessionUser(token) {
    if (!token) return null;
    const session = await this.userRepository.findSession(token);
    if (!session) return null;
    const user = await this.userRepository.findById(session.userId);
    if (!user) return null;
    return {
      session,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role
      }
    };
  }

  async logout(token) {
    const session = await this.userRepository.findSession(token);
    if (session) {
      await this.userRepository.deleteAllUserSessions(session.userId);
    }
  }
}
