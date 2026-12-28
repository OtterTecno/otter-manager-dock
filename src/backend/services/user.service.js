// ESM
export class UserService {
  constructor(userRepository) {
    this.userRepository = userRepository;
  }

  async listUsers() {
    return this.userRepository.findAll();
  }

  async createUser({ email, name, role, password }) {
    const existing = await this.userRepository.findByEmail(email);
    if (existing) {
      const err = new Error('Ya existe un usuario con ese correo');
      err.statusCode = 409;
      throw err;
    }
    return this.userRepository.create({ email, name, role, password });
  }

  async deleteUser(id, currentUserId) {
    if (id === currentUserId) {
      const err = new Error('No puedes eliminar tu propia cuenta activa');
      err.statusCode = 400;
      throw err;
    }
    return this.userRepository.delete(id);
  }
}
