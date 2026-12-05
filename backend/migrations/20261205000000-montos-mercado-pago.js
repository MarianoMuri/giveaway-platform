'use strict';

// Lo que informó Mercado Pago de cada compra, para verlo desde el panel sin entrar a la cuenta:
// mpAmount = importe cobrado por la venta; mpPaidAmount = lo que pagó el comprador (con intereses de cuotas, etc.)
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.addColumn('Orders', 'mpAmount', { type: Sequelize.DECIMAL(12, 2), allowNull: true });
    await queryInterface.addColumn('Orders', 'mpPaidAmount', { type: Sequelize.DECIMAL(12, 2), allowNull: true });
    await queryInterface.addColumn('Orders', 'mpStatus', { type: Sequelize.STRING(30), allowNull: true });
    await queryInterface.addColumn('Orders', 'mpCheckedAt', { type: Sequelize.DATE, allowNull: true });
  },
  async down(queryInterface) {
    await queryInterface.removeColumn('Orders', 'mpCheckedAt');
    await queryInterface.removeColumn('Orders', 'mpStatus');
    await queryInterface.removeColumn('Orders', 'mpPaidAmount');
    await queryInterface.removeColumn('Orders', 'mpAmount');
  },
};
