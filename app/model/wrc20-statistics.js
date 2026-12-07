module.exports = app => {
  const {INTEGER, CHAR} = app.Sequelize

  let WRC20Statistics = app.model.define('wrc20_statistics', {
    contractAddress: {
      type: CHAR(20).BINARY,
      primaryKey: true
    },
    holders: INTEGER.UNSIGNED,
    transactions: INTEGER.UNSIGNED
  }, {freezeTableName: true, underscored: true, timestamps: false})

  WRC20Statistics.associate = () => {
    const {Wrc20: WRC20} = app.model
    WRC20Statistics.belongsTo(WRC20, {as: 'wrc20', foreignKey: 'contractAddress'})
    WRC20.hasOne(WRC20Statistics, {as: 'statistics', foreignKey: 'contractAddress'})
  }

  return WRC20Statistics
}
