'use strict';

// Ganadores que carga el administrador a mano (con foto y video) y video opcional del premio de cada sorteo.
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('Winners', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
      title: Sequelize.STRING,
      prize: { type: Sequelize.STRING, allowNull: false },
      winnerName: Sequelize.STRING,
      winnerNumber: Sequelize.STRING,
      wonAt: Sequelize.DATE,
      imageUrl: Sequelize.STRING(500),
      videoUrl: Sequelize.STRING(500),
      published: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: true },
      createdAt: { type: Sequelize.DATE, allowNull: false },
      updatedAt: { type: Sequelize.DATE, allowNull: false },
    });
    await queryInterface.addColumn('Raffles', 'videoUrl', Sequelize.STRING(500));
  },
  async down(queryInterface) {
    await queryInterface.removeColumn('Raffles', 'videoUrl');
    await queryInterface.dropTable('Winners');
  },
};
