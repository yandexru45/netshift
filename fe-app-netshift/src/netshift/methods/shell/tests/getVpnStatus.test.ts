import { beforeEach, describe, expect, it, vi } from 'vitest';

const { executeShellCommand } = vi.hoisted(() => ({
  executeShellCommand: vi.fn(),
}));

vi.mock('../../../../helpers', () => ({ executeShellCommand }));

import { NetShiftShellMethods } from '../index';

describe('NetShiftShellMethods.getVpnStatus', () => {
  beforeEach(() => {
    executeShellCommand.mockReset();
    executeShellCommand.mockResolvedValue({
      stdout:
        '{"awg":{"interface":"awg0","up":true,"operstate":"unknown","rx_bytes":10,"tx_bytes":20,"proto":"amneziawg","endpoint":"1.2.3.4:51820","latest_handshake":1790000000}}',
      stderr: '',
    });
  });

  it('calls /usr/bin/netshift get_vpn_status with nobatch: true', async () => {
    const res = await NetShiftShellMethods.getVpnStatus();

    expect(executeShellCommand).toHaveBeenCalledWith(
      expect.objectContaining({
        command: '/usr/bin/netshift',
        args: ['get_vpn_status'],
        nobatch: true,
      }),
    );
    expect(res.success).toBe(true);
    if (res.success) {
      expect(res.data.awg.proto).toBe('amneziawg');
    }
  });

  it('calls checkRoute with nobatch: true and 60s timeout', async () => {
    executeShellCommand.mockResolvedValue({
      stdout: '{"verdict":"direct"}',
      stderr: '',
    });

    const res = await NetShiftShellMethods.checkRoute(
      'example.com',
      '192.168.1.10',
    );

    expect(executeShellCommand).toHaveBeenCalledWith(
      expect.objectContaining({
        command: '/usr/bin/netshift',
        args: ['check_route', 'example.com', '192.168.1.10'],
        nobatch: true,
        timeout: 60000,
      }),
    );
    expect(res.success).toBe(true);
  });
});
