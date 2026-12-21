# Generate a separate test workspace alongside Expo's unmodified project.
require 'xcodeproj'
Dir.chdir(File.expand_path('../../ios', __dir__))
device = ENV['MARS_QA_DEVICE_BUILD'] == '1'
platform = device ? 'iphoneos' : 'iphonesimulator'
name = device ? 'MarsDeviceQA' : 'MarsQA'
qa = name + '.xcodeproj'
project = Xcodeproj::Project.open('MarsTable.xcodeproj')
app = project.targets.find { |t| t.name == 'MarsTable' } or abort 'Run Expo iOS prebuild first'
info = Xcodeproj::Plist.read_from_path('MarsTable/Info.plist')
info['CFBundleDisplayName'] = 'Mars QA'
info.delete('CFBundleURLTypes')
info['NSLocalNetworkUsageDescription'] = 'Play a temporary test game on your Mac over Wi-Fi.' if device
Xcodeproj::Plist.write_to_path(info, name + '-Info.plist')
app.build_configurations.each do |c|
  c.build_settings['INFOPLIST_FILE'] = name + '-Info.plist'
  c.build_settings.delete('CODE_SIGN_ENTITLEMENTS')
  c.build_settings['CODE_SIGN_STYLE'] = 'Automatic'
  c.build_settings['PRODUCT_BUNDLE_IDENTIFIER'] = 'com.dennisling.marstable.qa'
  c.build_settings['SUPPORTED_PLATFORMS'] = platform
end
tests = project.new_target(:ui_test_bundle, 'MarsUITests', :ios, '16.4')
tests.add_dependency(app)
tests.add_file_references([project.main_group.new_file('../tests/native/MarsUITests.swift')])
tests.build_configurations.each do |c|
  c.build_settings.merge!(
    'PRODUCT_NAME' => tests.name, 'TEST_TARGET_NAME' => app.name, 'SWIFT_VERSION' => '5.0',
    'PRODUCT_BUNDLE_IDENTIFIER' => 'com.dennisling.marstable.qa.tests',
    'GENERATE_INFOPLIST_FILE' => 'YES', 'SUPPORTED_PLATFORMS' => platform, 'CODE_SIGN_STYLE' => 'Automatic',
    'TARGETED_DEVICE_FAMILY' => '1', 'ENABLE_USER_SCRIPT_SANDBOXING' => 'YES'
  )
end
project.save(qa)
# Buildable references in the scheme must point to the generated sibling.
project = Xcodeproj::Project.open(qa)
scheme = Xcodeproj::XCScheme.new
scheme.configure_with_targets(project.targets.find { |t| t.name == 'MarsTable' },
                              project.targets.find { |t| t.name == 'MarsUITests' }, launch_target: true)
scheme.test_action.build_configuration = 'Release'
[scheme.test_action, scheme.launch_action].each do |action|
  action.xml_element.attributes['selectedDebuggerIdentifier'] = ''
  action.xml_element.attributes['selectedLauncherIdentifier'] = 'Xcode.IDEFoundation.Launcher.PosixSpawn'
end
scheme.save_as(qa, name)
Xcodeproj::Workspace.new(qa, 'Pods/Pods.xcodeproj').save_as(name + '.xcworkspace')
