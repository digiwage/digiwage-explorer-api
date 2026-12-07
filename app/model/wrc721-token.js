module.exports = app => {
  const {CHAR} = app.Sequelize

  let WRC721Token = app.model.define('wrc721_token', {
    contractAddress: {
      type: CHAR(20).BINARY,
      primaryKey: true
    },
    tokenId: {
      type: CHAR(32).BINARY,
      primaryKey: true
    },
    holder: CHAR(20).BINARY
  }, {freezeTableName: true, underscored: true, timestamps: false})

  WRC721Token.associate = () => {
    const {Contract} = app.model
    Contract.hasMany(WRC721Token, {as: 'wrc721Tokens', foreignKey: 'contractAddress'})
    WRC721Token.belongsTo(Contract, {as: 'contract', foreignKey: 'contractAddress'})
  }

  return WRC721Token
}
