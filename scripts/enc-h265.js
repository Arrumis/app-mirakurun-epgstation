import { spawn, execFile } from 'node:child_process';

const ffmpeg = process.env.FFMPEG;
const ffprobe = process.env.FFPROBE;
const input = process.env.INPUT;
const output = process.env.OUTPUT;
const isDualMono = Number.parseInt(process.env.AUDIOCOMPONENTTYPE, 10) === 2;

const getDuration = path => new Promise((resolve, reject) => {
    execFile(ffprobe, ['-v', 'error', '-show_entries', 'format=duration', '-of', 'json', path], (err, stdout) => {
        if (err) return reject(err);
        try {
            const duration = Number.parseFloat(JSON.parse(stdout).format.duration);
            if (!Number.isFinite(duration) || duration <= 0) throw new Error('録画時間を取得できません');
            resolve(duration);
        } catch (error) {
            reject(error);
        }
    });
});

async function main() {
    if (!ffmpeg || !ffprobe || !input || !output) throw new Error('エンコードに必要な環境変数がありません');
    const duration = await getDuration(input);
    const args = [
        '-nostdin', '-n', '-loglevel', 'warning', '-progress', 'pipe:1', '-stats_period', '5',
        '-fix_sub_duration', '-i', input,
        '-map', '0:v:0', '-c:v', 'libx265', '-vf', 'bwdif=mode=send_field:parity=auto',
    ];
    if (isDualMono) {
        args.push('-filter_complex', '[0:a:0]channelsplit[FL][FR]', '-map', '[FL]', '-map', '[FR]',
            '-metadata:s:a:0', 'language=jpn', '-metadata:s:a:1', 'language=eng', '-ac', '1');
    } else {
        args.push('-map', '0:a');
    }
    args.push('-c:a', 'aac', '-b:a', '128k', '-map', '0:s?', '-c:s', 'mov_text',
        '-preset', 'veryfast', '-crf', '26', '-x265-params', 'pools=4:frame-threads=2:log-level=error',
        '-threads', '4', '-movflags', '+faststart', output);
    const child = spawn(ffmpeg, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let pending = '';
    let progress = {};
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', chunk => {
        pending += chunk;
        const lines = pending.split('\n');
        pending = lines.pop();
        for (const line of lines) {
            const pos = line.indexOf('=');
            if (pos < 0) continue;
            const key = line.slice(0, pos);
            progress[key] = line.slice(pos + 1).trim();
            if (key === 'progress') {
                const seconds = Number(progress.out_time_us) / 1000000;
                const percent = Number.isFinite(seconds) ? Math.min(1, Math.max(0, seconds / duration)) : 0;
                console.log(JSON.stringify({ type: 'progress', percent, log: `time=${progress.out_time || 'N/A'} speed=${progress.speed || 'N/A'}` }));
                progress = {};
            }
        }
    });
    child.stderr.pipe(process.stderr);
    child.on('error', error => { console.error(error); process.exitCode = 1; });
    child.on('close', code => { process.exitCode = code === 0 ? 0 : (code || 1); });
    process.on('SIGINT', () => child.kill('SIGINT'));
    process.on('SIGTERM', () => child.kill('SIGTERM'));
}
main().catch(error => { console.error(error); process.exitCode = 1; });
