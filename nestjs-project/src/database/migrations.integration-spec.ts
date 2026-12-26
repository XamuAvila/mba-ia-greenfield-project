import { DataSource } from 'typeorm';
import { User } from '../users/entities/user.entity';
import { Channel } from '../channels/entities/channel.entity';
import { RefreshToken } from '../auth/entities/refresh-token.entity';
import { VerificationToken } from '../auth/entities/verification-token.entity';
import { CreateUsersAndChannels1775687773260 } from './migrations/1775687773260-CreateUsersAndChannels';
import { CreateAuthTokens1777579850478 } from './migrations/1777579850478-CreateAuthTokens';
import { CreateVideos1798299021315 } from './migrations/1798299021315-CreateVideos';
import { createTestDataSource } from '../test/create-test-data-source';
import { Video } from '../videos/entities/video.entity';

const MANAGED_TABLES = [
  'users',
  'channels',
  'refresh_tokens',
  'verification_tokens',
  'videos',
];

describe('Database migrations (integration)', () => {
  let dataSource: DataSource;

  beforeAll(async () => {
    dataSource = createTestDataSource(
      [User, Channel, RefreshToken, VerificationToken, Video],
      {
        synchronize: false,
        migrations: [
          CreateUsersAndChannels1775687773260,
          CreateAuthTokens1777579850478,
          CreateVideos1798299021315,
        ],
      },
    );

    await dataSource.initialize();

    // Sequential: concurrent DROP ... CASCADE on related tables deadlocks.
    for (const table of [...MANAGED_TABLES, 'migrations']) {
      await dataSource.query(`DROP TABLE IF EXISTS "${table}" CASCADE`);
    }
    // Enum types outlive their tables and would make the migrations fail.
    await dataSource.query(
      'DROP TYPE IF EXISTS "verification_tokens_type_enum"',
    );
    await dataSource.query('DROP TYPE IF EXISTS "videos_status_enum"');
  });

  afterAll(async () => {
    // The last test undoes a migration, leaving a table missing.
    // Re-apply so the shared DB is fully migrated when subsequent suites run.
    await dataSource.runMigrations();
    await dataSource.destroy();
  });

  it('should apply all migrations and create all five tables', async () => {
    const ranMigrations = await dataSource.runMigrations();

    expect(ranMigrations).toHaveLength(3);
    expect(await existingTables(MANAGED_TABLES)).toEqual([
      'channels',
      'refresh_tokens',
      'users',
      'verification_tokens',
      'videos',
    ]);
  });

  it('should link videos to channels with a foreign key', async () => {
    const [foreignKey] = await dataSource.query<{ target: string }[]>(
      `SELECT confrelid::regclass::text AS target FROM pg_constraint
       WHERE contype = 'f' AND conrelid = 'videos'::regclass`,
    );
    expect(foreignKey.target).toBe('channels');
  });

  it('should revert the last migration and remove the videos table', async () => {
    await dataSource.undoLastMigration();

    expect(await existingTables(['videos', 'channels'])).toEqual(['channels']);
  });

  async function existingTables(names: string[]): Promise<string[]> {
    const rows = await dataSource.query<{ table_name: string }[]>(
      `SELECT table_name FROM information_schema.tables
       WHERE table_schema = 'public' AND table_name = ANY($1::text[])
       ORDER BY table_name`,
      [names],
    );
    return rows.map((row) => row.table_name);
  }
});
