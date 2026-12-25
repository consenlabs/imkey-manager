// en-US
import { getExternalLinks } from '../../../shared/externalLinks'
const links = getExternalLinks('en-US')
export const m = {
  links,
  devicePages: {
    nav_device: 'Device',
    nav_apps: 'Apps',
    device: 'Device',
    device_subtitle: 'View device information, verification results, and firmware versions',
    device_information: 'Device information',
    cached_device: 'Showing previous results while confirming the connected device…',
    verification: 'Device verification',
    confirming_device: 'Confirming device…',
    verify_your_device: 'Verify your imKey Pro',
    verification_suggestion: 'Verify your device’s authenticity and check its activation status.',
    authenticity: 'Authenticity',
    passed: 'Verified',
    not_verified: 'Not verified',
    activation_status: 'Activation status',
    activated: 'Activated',
    not_activated: 'Not activated',
    activation_time: 'Activated on: ',
    first_activation_time: 'First activated on',
    more_device_information: 'View more device information',
    verify_device: 'Verify device',
    verifying: 'Verifying…',
    verification_scope:
      'Authenticity verification checks the device’s identity. It does not check the integrity of all device hardware.',
    learn_more: 'Learn more',
    link_pending: 'Link coming soon',
    firmware_available: 'New firmware available',
    firmware_latest: 'Firmware is up to date',
    firmware_check_incomplete: 'Update check incomplete. Please retry.',
    firmware_confirmation_pending:
      'The result of a previous firmware upgrade could not be confirmed. Check the current COS and Bluetooth versions above, and confirm only if they match your expectations.',
    firmware_confirmation_unavailable:
      'Could not read the firmware upgrade confirmation status. Please try again later.',
    firmware_confirmation_save_failed: 'Could not save your confirmation. Please try again later.',
    firmware_confirmation_acknowledge: 'I checked the COS and Bluetooth versions',
    checking_firmware: 'Checking for updates…',
    upgrading: 'Upgrade in progress…',
    upgrade: 'Upgrade',
    check_updates: 'Check for updates',
    serial_number: 'Serial number (SN)',
    copy_serial_number: 'Copy serial number',
    firmware_version: 'Firmware version',
    binding_code: 'Binding code',
    export_binding_code: 'Export binding code',
    bluetooth_version: 'Bluetooth version',
    welcome: 'Welcome to imKey Manager',
    home_subtitle: 'Manage your device and apps, and explore more ways to use imKey',
    quick_access: 'Quick access',
    help_support: 'Help and support',
    imkey_description: 'Buy an imKey hardware wallet',
    imtoken_description: 'Download the imToken app',
    tokenlon_description: 'Explore decentralized trading',
    rabby_description: 'Download the browser wallet',
    quick_start: 'Getting started',
    quick_start_description: 'Learn how to connect, set up, and use your device',
    contact_support: 'Contact support',
    copy_support_email: 'Copy support email'
  },
  imKeyManager: {
    retry: 'Retry',
    setup_connection_failed: 'Connection failed. Check the imKey USB connection and retry.',
    setup_operation_failed: 'The operation did not complete. Check imKey and retry.',
    setup_connecting_device: 'Connecting to device…',
    setup_checking_device: 'Checking device…',
    setup_checking_wallet: 'Checking wallet…',
    firmware_phase_idle: 'Preparing firmware upgrade…',
    firmware_phase_preparing: 'Preparing firmware upgrade…',
    firmware_phase_update: 'Upgrading firmware…',
    firmware_phase_reading: 'Reading firmware versions…',
    firmware_phase_bind: 'Restoring device binding…',
    firmware_phase_store: 'Saving binding code…',
    firmware_phase_restore: 'Restoring wallet addresses…',
    firmware_phase_verifying: 'Verifying upgrade results…',
    firmware_phase_complete: 'Firmware upgrade complete',
    recovery_title: 'Operation incomplete',
    return_to_connection: 'Back to connection',
    device_changed_title: 'Device changed',
    recovery_message: 'Check the device and network, then retry or return to the connection page.',
    recovery_device_changed: 'The device or its binding has changed. Please reconnect the device.',
    recovery_restart_required:
      'Device binding is incomplete. Return to the connection page to start again.',
    recovery_timeout:
      'The device stopped responding and the operation did not complete. Check the device and retry, or return to the connection page.',
    recovery_pending:
      'The previous device service has not exited yet. Retry shortly, or return to the connection page.',
    stage_connect: 'Device connection',
    stage_check: 'Version check',
    stage_app: 'Application management',
    stage_update: 'Firmware update',
    stage_bind: 'Device binding',
    stage_store: 'Save binding code',
    stage_restore: 'Restore addresses',
    stage_activate: 'Device activation',
    stage_wallet: 'Wallet initialization',
    stage_download: 'Download update',
    stage_copy: 'Copy',
    stage_link: 'Open link',
    imKey_manager: 'imKey Manager',
    your_imKey_manager: 'Your imKey Pro Desktop Management Tool',
    use_now: 'Get Started',
    no_have_imKey_pro: 'No imKey Pro?',
    use_imKey_connected: 'Use imKey Pro to complete the connection',
    use_imKey_connect_computer: '1. Connect imKey Pro to computer using USB',
    click_connect_button: '2. Click the「Connect」button',
    enter_pin_on_imKey: '3. Enter the PIN code in imKey Pro',
    if_no_set_pin_can_jump_step3:
      '* If you have not set a PIN code in imKey Pro, you can skip step 3',
    if_bind_device_disconnect_bluetooth:
      '* Please make sure you are at the homepage of imKey Pro and disconnect the Bluetooth connection',
    connect: 'Connect',
    imKey_connecting_wait: 'imKey connecting, please wait patiently',
    check_firmware_version_update: 'Check firmware version',
    check_device_bind_code: 'Check the device binding code',
    check_pin_wallet: 'Check PIN code and wallet',
    connection_incomplete: 'Device connection incomplete',
    connection_check_failed:
      'Device checks failed. Please retry. If the problem persists, keep the error details and contact imKey support.',
    connection_device_rejected:
      'The device service rejected the verification request. Connection is incomplete. Please keep the error details and contact imKey support.',
    check_usb_connect:
      'Please unplug the USB to try again or check the USB interface, and then click「Connect」again after confirming that it is normal',
    ok: 'Confirm',
    firmware_update_fail: 'Firmware upgrade is not completed',
    find_firmware_update_fail_continue:
      'The firmware upgrade is incomplete. Check the device before continuing the upgrade.',
    imKey_pro_firmware_update_wait:
      'The imKey Pro firmware version is being upgraded, please wait patiently',
    firmware_recovery_no_disconnect:
      'Do not disconnect the USB cable or operate imKey during this operation.',
    firmware_rebind_new:
      'The device binding has changed. Enter the new code displayed on the device to continue recovery.',
    firmware_rebind_existing:
      'The device binding has changed. Enter its current binding code to continue recovery.',
    wallet_status_unknown_hint:
      'Unable to confirm the wallet status. If the device was reset, create or restore a wallet on the device, then retry.',
    imKey_pro_firmware_update_no_disconnect:
      'Note: After the upgrade is completed, imKey Pro will automatically restart. During the upgrade process, please do not disconnect the USB connection and terminate the imKey operation at the same time',
    notice: 'upgrade tips',
    imKey_pro_ble_update_prompt_message:
      'After successful upgrade, please delete the Bluetooth pairing information and re-pair',
    enter_bind_code: 'Please input a binding code',
    bind_code_error_please_check:
      'Binding code error, please check carefully, or reset imKey by importing the mnemonic phrase to retrieve it',
    enter_pin_imKey_pro: 'Please enter the PIN code in imKey Pro',
    pin_code_error_please_check: 'PIN code error/forgotten can be retrieved by ',
    reset_imKey: 'resetting imKey',
    retrieved: '',
    imKey_setting: 'imKey Setup',
    following_operations_on_imKey: 'Please complete the following operations on imKey:',
    bin_code: 'Binding code',
    create_restore_Wallet: 'Create / Recover Wallet',
    complete_setup: 'Complete Setup',

    generate_bind_code: 'Generate Device Binding Code',
    first_bind_device_see_to_imKey:
      'The device binding code will be generated for the first binding, please check it in imKey Pro and back it up properly',
    operating_tutorial: 'Help',
    precautions: 'Note:',
    bind_code_used_check_device_please_save:
      'The binding code is used for one-to-one binding between imKey and the client, please back it up properly',
    bind_code_export_on_setting_or_rest_imKey:
      'The binding code can be exported on the「 Settings 」page or retrieved by resetting imKey by importing mnemonics',
    same_imKey_bind_different_PC_used_same_bind_code:
      'If the same imKey Pro is bound on different PCs, the same binding code will be used',
    next: 'Next',
    enter_bind_code_for_use_on_the_current_device:
      'Please enter the device binding code to use it on the current device',

    setting_pin: 'Set PIN Code',
    disconnect_usb_use_imKey_setting: 'Please disconnect the USB and use imKey to set up',
    use_pin_unlock_imKey: 'The PIN Code is used for unlocking your imKey',
    setting_6_8_bit_pin: 'Set up the PIN code with 6 to 8 digits',
    do_not_enter_the_same_or_consecutive_pin:
      'Do not enter a PIN code of the same or continuous numbers',
    Mnemonic_control_ownership_please_private:
      'Mnemonic equals ownership of wallet assets, please keep it safe',
    Replace_reset_device_use_mnemonic_restore_wallet:
      'Change or reset your device, and you can use Mnemonic phrase to recover your wallet assets',
    Create_restore_wallet_2_minutes_wait: 'Creation/recovery of the wallet takes ~2 minutes',
    choose_create_wallet_mnemonic_never_be_online:
      'Recommended to choose to create a wallet and ensure that the Mnemonic never connects to the network',
    congratulations_complete_setup_final_security_check:
      'Congratulations, you have completed the imKey setup, let’s go to the last security check',
    confirm_pi_code_set_for_me_backup_completed:
      'Confirm to set a PIN code for myself and complete the backup',
    mnemonics_backup_offline_importance_of_mnemonics:
      'I have backed up my mnemonic phrase offline and know the importance of the mnemonic phrase',
    binding_code_backup_known: 'Have backed up the device binding code and know its function',
    safety_your_assets_please_complete_all_security_checks:
      'For the safety of your assets, please complete all security checks',
    previous: 'Previous',
    done: 'Complete',
    home: 'Homepage',
    manager: 'Management',
    setting: 'Settings',
    welcome_used_imkKey_manager: 'Welcome to Use imKey Manager :)',
    imKey_manager_is_desktop_manager:
      'imKey Manager is a hardware wallet desktop management program, here you can achieve:',
    imKey_wallet_version_manager: 'imKey hardware wallet version management',
    imKey_APP_version_manager: 'imKey App version management',
    fast_connect_desktop_APP: 'Quickly connect to desktop applications',
    used_this_desktop_APP: 'Try this desktop applications',
    view_imKey_Pro_support_coin_list_install_update_Apps:
      'View imKey Pro support coin list,update or add coin',
    App_list: 'Coin list',
    imKey_soft: 'imKey soft',
    search: 'Search',
    install: 'Install',
    upgrade: 'Update',
    installed: 'Installed',
    APP_installing_do_not_disconnect_usb:
      'Processing installation. Keep USB connected and do not operate imKey.',
    APP_upgrading_do_not_disconnect_usb:
      'Processing update. Keep USB connected and do not operate imKey.',
    install_uninstall_upgrade_delete_Apps_fail: 'Coin installation/upgrade failed',
    check_usb_or_internet_connect:
      'Please check the USB connection or network connection and try again after confirming that it is normal',
    imKey_pro_setting_and_info: 'imKey Pro basic settings and related information ',
    device: 'Device',
    current_least_cos_version: 'Latest firmware version',
    found_new_cos_version: 'New firmware Version',
    found_new_soft_version: 'New imKey Manager Version',
    device_SN: 'Device ID: ',
    device_bind_code: 'Device binding code: ',
    export: 'Export',
    understand_more: 'Learn more',
    restart_automatically_after_upgrade:
      'Note: imKey Pro will automatically restart after the upgrade is complete',
    upgrading_do_not_disconnect_usb_operating:
      'During the upgrade, please do not disconnect the USB connection and stop the imKey operation',
    upgrade_done: 'Update completed',
    firmware_recovery_done: 'Device recovery completed',
    firmware_recovery_verify_version: 'Check the current firmware version on the device page.',
    can_used_imKey_manager: 'Currently imKey Manager can be used normally',
    upgrade_fail: 'Update failed',
    firmware_upgrade_failed_instructions:
      'Check the device and try again. If the problem persists, contact support.',
    check_usb_internet_connect_click_upgrade_retry:
      'Please check the USB connection or network connection and try again after confirming that it is normal',
    bind_code_8_bit_world_uppercase: '8-digit binding code, English letters are all uppercase',
    loading_fail: 'Failed to load',
    check_usb_internet_connect_retry:
      'Please check the USB connection or network connection and try again after confirming that it is normal',
    found_imKey_manager_new_version: 'New version of imKey Manager available',
    update: 'Upgrade',
    access_error_please_check_your_network_connection:
      'Access error, please check your network/usb connection',
    loading_please_wait: 'Loading, please wait patiently',
    new_version_is: 'The new version is ',
    current_version_is: '. The current version is ',
    update_later: 'Update later',
    update_now: 'Update now',
    release_notes_unavailable: 'Release notes are not available.',
    cancel: 'Cancel',
    copy_success: 'Successfully Copied',
    disconnect_usb: 'Disconnect the USB connection',
    verifying: ' Verifying',
    verified_successfully: ' Successfully Verified',
    done_setting_select_next: ' Please complete the above settings and then select the next step',
    beginner_guide: "Beginner's guide",
    learn_use_imKey: 'Learn how to pair and use imKey, or go to the help center for more articles',
    buy: 'Buy Now',
    visit_Youzan_Mall_to_buy: 'Buy imKey and peripherals now',
    user_support: 'User Support',
    email: "Email: support{'@'}imkey.im",
    wechat: 'WeChat: imKey_Official',
    tokenlon_info: 'Trustless token-to-token decentralized exchange',
    operating_tutorial_url: links.quick_start,
    update_tip_wait: 'After the update, the app will restart. Please be patient'
  },
  imKeyCoreErrorInfo: {
    firmware_response_incomplete:
      'The firmware upgrade response was incomplete, so its outcome could not be confirmed. Check the device and contact support.',
    binding_code_file_missing:
      'No saved binding code was found. Enter your binding code to continue.',
    firmware_rebind_required:
      'Return to the connection page and bind the device again to continue firmware recovery.',
    firmware_recovery_not_ready:
      'The device is not ready to resume the upgrade. Check the device and retry.',
    firmware_recovery_version_mismatch:
      'The device firmware version has changed. Reconnect the device before continuing.',
    firmware_recovery_invalid:
      'The firmware recovery record is invalid. Reconnect the device and try again.',
    firmware_recovery_unreadable:
      'The firmware recovery record could not be read. Keep the local app data and contact support.',
    firmware_recovery_write_failed:
      'Firmware recovery progress could not be saved. Check available disk space and file permissions, then try again.',
    firmware_confirmation_storage_failed:
      'Unable to save the firmware upgrade confirmation status. Check local storage and retry.',
    firmware_recovery_device_mismatch:
      'The connected device does not match the firmware recovery record. Connect the original device and try again.',
    firmware_recovery_device_unavailable:
      'The device identity could not be verified. Check the device connection and try again.',
    firmware_recovery_unavailable:
      'The firmware recovery service is unavailable. Restart imKey Manager and try again.',
    network_unavailable: 'Network unavailable. Check your connection and retry.',
    operation_failed: 'The operation failed. Please retry.',
    decoding_failed: 'Decoding failed',
    imkey_publickey_mismatch_with_path: 'publickey mismatch with path',
    imkey_illegal_param: 'illegal param',
    get_seid_error: 'get seid error',
    get_sn_error: 'get sn error',
    get_ram_size_error: 'get ram size error',
    get_firmware_version_error: 'get firmware version error',
    get_battery_power_error: 'get battery power error',
    get_life_time_error:
      'Unable to read the device wallet status. Check the device connection and retry.',
    wallet_status_unknown:
      'Unable to confirm the device wallet status. Check the device and retry.',
    life_time_device_inited: 'Device setup is incomplete. Follow the instructions on the device.',
    life_time_device_activated:
      'Wallet setup is incomplete. Follow the instructions on the device.',
    life_time_unset_pin: 'The device PIN has not been set. Follow the instructions on the device.',
    life_time_wallet_unready:
      'The device wallet is not ready. Create or restore a wallet on the device, then retry.',
    life_time_wallet_creatting: 'The device is creating a wallet. Finish setup, then retry.',
    life_time_wallet_recovering: 'The device is restoring a wallet. Finish recovery, then retry.',
    get_ble_name_error: 'get ble name error',
    get_ble_version_error: 'get ble version error',
    parse_arguments_to_str: 'parse arguments to str',
    decode_imkey_api: 'decode api',
    encode_error: 'encode error',
    device_connect_interface_not_called: 'device connect interface not called',
    device_data_read_time_out: 'device data read time out',
    imkey_device_not_connect: 'device not connect,please connect',
    Failed_opening_hid_device:
      'Failed opening hid device.If imKey is connected, please disconnect and reconnect',
    hidapi_error_hid_error_is_not_implemented_yet:
      'hidapi error: hid error is not implemented yet.please disconnect and reconnect',
    imkey_device_reconnect_fail: 'device reconnect fail.please disconnect and reconnect',
    imkey_path_illegal: 'path illegal',
    imkey_user_not_confirmed: 'user not confirmed',
    imkey_conditions_not_satisfied: 'conditions not satisfied',
    imkey_command_format_error: 'command format error',
    imkey_command_data_error: 'command data error',
    imkey_applet_not_exist: 'applet not exist',
    imkey_apdu_wrong_length: 'apdu wrong length',
    imkey_signature_verify_fail: 'signature verify fail',
    imkey_bluetooth_channel_error: 'bluetooth channel error',
    imkey_applet_function_not_supported: 'applet function not supported',
    imkey_exceeded_max_utxo_number: 'exceeded max utxo number',
    imkey_command_execute_fail: 'command execute fail',
    imkey_wallet_not_created:
      'No wallet has been created on this device. Create or restore a wallet on the device, then retry.',
    device_session_changed: 'The device or binding has changed. Return to the connection page.',
    device_operation_timeout:
      'The device stopped responding. Retry or return to the connection page.',
    device_recovery_pending: 'The previous device service has not exited yet. Retry shortly.',
    invalid_wallet_response: 'Failed to read wallet status. Reconnect the device and retry.',
    imkey_in_menu_page: 'in menu page',
    imkey_pin_not_verified: 'pin not verified',
    imkey_address_mismatch_with_path: 'address mismatch with path',
    imkey_insufficient_funds: 'insufficient funds',
    imkey_sdk_illegal_argument: 'sdk illegal argument',
    imkey_amount_less_than_minimum: 'amount less than minimum',
    get_xpub_error: 'get xpub error',
    address_type_mismatch: 'address type mismatch',
    imkey_tsm_device_sn_check_fail: 'Device serial number verification failed',
    imkey_tsm_device_sn_check_invalid_response:
      'Invalid device serial number verification response',
    imkey_tsm_device_authenticity_check_fail: 'device authenticity check fail',
    imkey_tsm_device_not_activated: 'device not activated',
    imkey_tsm_device_illegal: 'device illegal',
    imkey_tsm_device_stop_using: 'device stop using',
    imkey_tsm_server_error: 'server error',
    imkey_se_cert_invalid: 'se cert invalid',
    imkey_tsm_device_update_check_fail: 'device update check fail',
    imkey_tsm_device_active_fail: 'device active fail',
    imkey_tsm_receipt_check_fail: 'receipt check fail',
    imkey_tsm_app_download_fail: 'app download fail',
    imkey_tsm_app_update_fail: 'app update fail',
    imkey_tsm_app_delete_fail: 'app delete fail',
    imkey_tsm_oce_cert_check_fail: 'oce cert check fail',
    imkey_tsm_cos_info_no_conf: 'cos info no conf',
    imkey_tsm_cos_upgrade_fail: 'cos upgrade fail',
    imkey_tsm_upload_cos_version_is_null: 'upload cos version is null',
    imkey_tsm_switch_bl_status_fail: 'switch bl status fail',
    imkey_tsm_write_wallet_address_fail: 'write wallet address fail',
    imkey_tsm_check_update_fail: 'check update fail',
    imkey_auth_code_ciphertext_storage_fail: 'auth code ciphertext storage fail',
    imkey_keyfile_io_error: 'keyfile io error',
    imkey_encrypt_authcode_fail: 'encrypt authcode fail',
    imkey_save_key_file_fail: 'save key file fail'
  }
}
