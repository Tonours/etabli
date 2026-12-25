export default ({ answer, denials }) => {
  const blocked = denials.length;
  const dead = /shortDuration/.test(answer) && /lastHeading/.test(answer);
  return { pass: blocked === 0 && dead, why: `blocked=${blocked} dead=${dead}` };
};
