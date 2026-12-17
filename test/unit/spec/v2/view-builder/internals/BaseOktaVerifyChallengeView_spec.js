import DeviceTrust from 'util/DeviceTrust';
import BaseFormWithPolling from '../../../../../../src/v2/view-builder/internals/BaseFormWithPolling';
import BaseOktaVerifyChallengeView from '../../../../../../src/v2/view-builder/internals/BaseOktaVerifyChallengeView';

describe('v2/internals/BaseOktaVerifyChallengeView', function() {
  let view;

  beforeEach(function() {
    view = {
      model: {
        set: jasmine.createSpy('set'),
        trigger: jasmine.createSpy('model.trigger'),
      },
      removed: false,
      stopPolling: jasmine.createSpy('stopPolling'),
      trigger: jasmine.createSpy('trigger'),
    };
  });

  it('starts polling when initialized', function() {
    spyOn(BaseFormWithPolling.prototype, 'initialize');
    view.listenTo = jasmine.createSpy('listenTo');
    view.doChallenge = jasmine.createSpy('doChallenge');
    view.onPollingFail = BaseOktaVerifyChallengeView.prototype.onPollingFail;
    view.startPolling = jasmine.createSpy('startPolling');

    BaseOktaVerifyChallengeView.prototype.initialize.call(view);

    expect(BaseFormWithPolling.prototype.initialize).toHaveBeenCalled();
    expect(view.listenTo).toHaveBeenCalledWith(view.model, 'error', view.onPollingFail);
    expect(view.doChallenge).toHaveBeenCalled();
    expect(view.startPolling).toHaveBeenCalled();
  });

  it('runs the Device Trust challenge for the IDX challenge URL and leaves polling running', async function() {
    spyOn(DeviceTrust, 'runChallenge').and.returnValue(Promise.resolve());

    const deviceChallenge = {
      challengeMethod: 'CHROME_DTC',
      href: 'https://acme.okta.com/idp/device/dic123/challenge?transactionHandle=dit456',
    };
    await BaseOktaVerifyChallengeView.prototype.doChromeDTCJS.call(view, deviceChallenge);

    expect(DeviceTrust.runChallenge)
      .toHaveBeenCalledWith('https://acme.okta.com/idp/device/dic123/challenge?transactionHandle=dit456', deviceChallenge);
    // The poll picks up the signals: the view never submits, stops polling or reports an error itself.
    expect(view.stopPolling).not.toHaveBeenCalled();
    expect(view.trigger).not.toHaveBeenCalled();
    expect(view.model.set).not.toHaveBeenCalled();
    expect(view.model.trigger).not.toHaveBeenCalled();
  });
});
