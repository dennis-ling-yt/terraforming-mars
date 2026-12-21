// Only used for the simulator's alerts scheme. Resolve the production adapter
// normally, replacing only the Expo notification API it calls.
const path = require('node:path');
const {getDefaultConfig} = require('expo/metro-config');
const config = getDefaultConfig(path.resolve(__dirname, '../..'));
config.resolver.resolveRequest = (context, name, platform) => {
  if (platform === 'ios' && name === 'expo-notifications') {
    return {type: 'sourceFile', filePath: path.join(__dirname, 'alerts-simulator.js')};
  }
  return context.resolveRequest(context, name, platform);
};
module.exports = config;
